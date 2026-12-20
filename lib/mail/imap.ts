import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { prisma } from "../db.ts";
import { getImapSettings } from "../app-config.ts";
import { ingestInbound, type InboundAttachment } from "../inbound.ts";
import { absolutePath, saveBuffer } from "../upload.ts";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const MAILBOX = "INBOX";
const STATE_KEY = "imap:INBOX";

interface ImapState {
  uidValidity: string;
  lastUid: number;
  [k: string]: string | number;
}

async function readState(): Promise<ImapState> {
  const row = await prisma.setting.findUnique({ where: { key: STATE_KEY } });
  const v = row?.value as Partial<ImapState> | undefined;
  return { uidValidity: v?.uidValidity ?? "", lastUid: v?.lastUid ?? 0 };
}

async function writeState(state: ImapState): Promise<void> {
  await prisma.setting.upsert({
    where: { key: STATE_KEY },
    update: { value: state },
    create: { key: STATE_KEY, value: state },
  });
}

function bodyText(parsed: Awaited<ReturnType<typeof simpleParser>>): string {
  if (parsed.text) return parsed.text;
  const html = typeof parsed.html === "string" ? parsed.html : "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
}

import { detectBounce } from "./bounce.ts";
export { detectBounce };

export interface SyncResult {
  fetched: number;
  replies: number;
  bounces: number;
  ignored: number;
  unmatched: number;
  aiReplied?: number;
  aiHandoff?: number;
  unsubscribed?: number;
  errors: string[];
}

/**
 * 增量同步 INBOX：
 *   - UIDVALIDITY 变了就从头扫（邮箱被重建/迁移时）
 *   - 每处理一封就推进游标，崩溃最多重复处理一封（Message-ID 唯一键会挡住重复入库）
 */
export async function syncInbox(limit = 50): Promise<SyncResult> {
  const imap = getImapSettings();
  if (!imap) throw new Error("IMAP 未配置：请在设置页填写收信邮箱");

  const result: SyncResult = { fetched: 0, replies: 0, bounces: 0, ignored: 0, unmatched: 0, errors: [] };

  const client = new ImapFlow({
    host: imap.host,
    port: imap.port,
    secure: imap.secure,
    doSTARTTLS: imap.secure ? undefined : true,
    auth: { user: imap.user, pass: imap.pass },
    logger: false,
    tls: { rejectUnauthorized: true },
  });

  client.on("error", (e: Error) => console.warn("IMAP connection:", e.message));
  await client.connect();
  const lock = await client.getMailboxLock(MAILBOX);
  try {
    const uidValidity = String((client.mailbox as { uidValidity?: bigint }).uidValidity ?? "");
    const state = await readState();
    let lastUid = state.uidValidity === uidValidity ? state.lastUid : 0;
    if (state.uidValidity !== uidValidity && state.uidValidity) {
      // 邮箱重建过：从头来
      lastUid = 0;
    }
    await writeState({ uidValidity, lastUid });

    const mailbox = client.mailbox;
    if (!mailbox) return result;
    const exists = mailbox.exists ?? 0;
    if (exists === 0) return result;

    const found = await client.search({ uid: `${lastUid + 1}:*` }, { uid: true });
    // 必须从最早的开始处理：积压超过一批时，取最新的会导致中间的信永远跳过
    const uids = (found || []).filter((u) => u > lastUid).sort((a, b) => a - b).slice(0, limit);
    if (uids.length === 0) return result;

    // 处理成功到哪个 UID 就记到哪；失败一封就停，下一轮重试，绝不跳过
    let lastOk = lastUid;
    for (const uid of uids) {
      result.fetched += 1;
      try {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        const raw = msg.source;

        // 先落原始 .eml 再解析：解析失败也能回看原文
        let rawPath: string | undefined;
        try {
          const sha = createHash("sha256").update(raw).digest("hex");
          const now = new Date();
          const rel = path.join(
            "raw",
            String(now.getFullYear()),
            String(now.getMonth() + 1).padStart(2, "0"),
            `${sha}.eml`,
          );
          const abs = absolutePath(rel);
          await mkdir(path.dirname(abs), { recursive: true });
          await writeFile(abs, raw);
          rawPath = rel;
        } catch {
          // 原文保存失败不影响收信
        }

        const parsed = await simpleParser(raw);

        // 客户来信里的附件：落盘 + 挂到消息上（最多 10 个、单个 10MB、类型白名单）
        const attachments: InboundAttachment[] = [];
        for (const a of parsed.attachments ?? []) {
          if (attachments.length >= 10) break;
          if (!a.filename) continue;
          if (a.size > 10 * 1024 * 1024) continue;
          // 跳过签名里的小图标（inline 且很小），客户截图通常大于 20KB
          if (a.contentDisposition === "inline" && a.size < 20 * 1024) continue;
          try {
            attachments.push(await saveBuffer(a.content, a.filename));
          } catch {
            // 类型不在白名单就跳过，不影响正文入库
          }
        }
        const fromAddr = parsed.from?.value?.[0];
        const email = fromAddr?.address ?? "";
        const messageId = parsed.messageId ?? `<imap-${uid}@local>`;

        const existing = await prisma.message.findUnique({ where: { messageId } });
        if (existing) {
          await writeState({ uidValidity, lastUid: uid });
          continue;
        }

        const r = await ingestInbound({
          fromEmail: email,
          fromName: fromAddr?.name,
          subject: parsed.subject ?? "",
          text: bodyText(parsed),
          html: typeof parsed.html === "string" ? parsed.html : undefined,
          messageId,
          inReplyTo: parsed.inReplyTo,
          references: Array.isArray(parsed.references)
            ? parsed.references.join(" ")
            : parsed.references,
          date: parsed.date ?? new Date(),
          bounce: detectBounce(raw.toString("utf8"), parsed),
          autoSubmitted: String(parsed.headers.get("auto-submitted") ?? ""),
          attachments,
          rawPath,
        });

        if (r.kind === "reply") {
          result.replies += 1;
          // 收到客户来信 → 立刻让 AI 判定（命中就回，没命中转人工）
          if (process.env.AI_AUTO_REPLY === "true" && r.threadId) {
            try {
              const { respondToThread } = await import("../ai/respond.ts");
              const ai = await respondToThread(r.threadId);
              if (ai.replied) result.aiReplied = (result.aiReplied ?? 0) + 1;
              else result.aiHandoff = (result.aiHandoff ?? 0) + 1;
            } catch (e) {
              result.errors.push(`ai: ${e instanceof Error ? e.message : String(e)}`);
            }
          }
        } else if (r.kind === "bounce") result.bounces += 1;
        else if (r.kind === "unsubscribe") result.unsubscribed = (result.unsubscribed ?? 0) + 1;
        else if (r.kind === "inbox") result.unmatched += 1;
        else result.ignored += 1;
      } catch (e) {
        result.errors.push(`uid ${uid}: ${e instanceof Error ? e.message : String(e)}`);

        // 同一封连续失败 3 次就跳过，否则一封毒信能把整个收信箱永久卡死
        const key = `imap:fail:${uid}`;
        const prev = await prisma.setting.findUnique({ where: { key } });
        const fails = Number((prev?.value as { n?: number } | undefined)?.n ?? 0) + 1;
        await prisma.setting
          .upsert({
            where: { key },
            update: { value: { n: fails } },
            create: { key, value: { n: fails } },
          })
          .catch(() => {});

        if (fails < 3) break; // 先重试，下一轮还从这封开始
        result.errors.push(`uid ${uid}: 连续失败 ${fails} 次，跳过`);
        // 跳到它：吞掉这封，继续处理后面的
      }
      lastOk = uid;
      await prisma.setting.deleteMany({ where: { key: `imap:fail:${uid}` } }).catch(() => {});
      await writeState({ uidValidity, lastUid: lastOk });
    }
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }

  return result;
}
