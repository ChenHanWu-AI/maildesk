import { recordBounce } from "./mail/record-bounce.ts";
import { getSmtpSettings } from "./app-config.ts";
import { prisma } from "./db.ts";
import { transitThread, recordInboundThread } from "./transit.ts";
import { applyUnsubscribe } from "./unsubscribe.ts";
import { STAGE } from "./stage.ts";
import { looksLikeUnsubscribe } from "./unsub-keywords.ts";
import { getUnsubConfig } from "./unsub-config.ts";
import { parseUnsubSubject, verifyUnsubToken } from "./unsub-token.ts";

export interface InboundAttachment {
  filename: string;
  mime: string;
  size: number;
  sha256: string;
  storageKey: string;
}

export interface InboundInput {
  fromEmail: string;
  fromName?: string;
  subject: string;
  text: string;
  html?: string;
  messageId: string;
  inReplyTo?: string;
  references?: string;
  date: Date;
  /** 退信：腾讯企业邮不提供 Final-Recipient，只能从附带的原邮件里取失败地址 */
  bounce?: { email: string; status?: string; permanent?: boolean; originalId?: string; reason?: string };
  autoSubmitted?: string;
  /** 客户来信带的附件（已落盘） */
  attachments?: InboundAttachment[];
  /** 原始 .eml 相对路径（uploads/raw/...） */
  rawPath?: string;
}

export interface IngestResult {
  kind: "reply" | "inbox" | "bounce" | "ignored" | "unsubscribe";
  customerId?: number;
  threadId?: number;
  note?: string;
}

function normalizeSubject(s: string): string {
  return (s || "(无主题)").replace(/^((re|fwd|答复)\s*:\s*)+/i, "").trim().slice(0, 180);
}

/**
 * 去掉回复里夹带的原文：
 *   "---原始邮件---"、"On ... wrote:"、"> " 引用行
 * 不去掉的话，AI 会把我们自己上一封邮件的内容当成客户的问题。
 */
export function stripQuoted(text: string): string {
  let t = text.replace(/\r\n/g, "\n");

  const markers = [
    /^\s*-{2,}\s*原始邮件\s*-{2,}\s*$/m,
    /^\s*-{2,}\s*Original Message\s*-{2,}\s*$/im,
    /^\s*On .+wrote:\s*$/im,
    /^\s*在 .+写道[:：]\s*$/m,
  ];
  for (const re of markers) {
    const m = t.match(re);
    if (m && m.index !== undefined) t = t.slice(0, m.index);
  }

  t = t
    .split("\n")
    .filter((line) => !line.trim().startsWith(">"))
    .join("\n");

  return t.replace(/\n{3,}/g, "\n\n").trim();
}

/** 从 DSN 正文里取硬退地址 */
export function parseBounce(dsn: string): { email: string; status: string } | null {
  const recipient = dsn.match(/Final-Recipient:\s*rfc822;\s*([^\s;]+)/i)?.[1];
  const action = dsn.match(/Action:\s*(\w+)/i)?.[1]?.toLowerCase();
  const status = dsn.match(/Status:\s*([245]\.\d+\.\d+)/i)?.[1];
  if (!recipient) return null;
  if (action && action !== "failed") return null;
  if (status && !status.startsWith("5.")) return null; // 4.x 是临时失败，不当硬退
  return { email: recipient.trim().toLowerCase(), status: status ?? "5.0.0" };
}

async function attachToMessage(messageId: number, list?: InboundAttachment[]) {
  if (!list?.length) return;
  await prisma.attachment.createMany({
    data: list.map((a) => ({
      messageId,
      filename: a.filename,
      mime: a.mime,
      size: a.size,
      sha256: a.sha256,
      storageKey: a.storageKey,
    })),
  });
}

/**
 * 收进来一封信： *   退信 → 写抑制名单 + 客户标硬退
 *   自动回复 → 忽略
 *   普通来信 → 按 In-Reply-To / 发件人归并到会话，会话转「待处理」，客户派生状态
 */
export async function ingestInbound(input: InboundInput): Promise<IngestResult> {
  const from = input.fromEmail.toLowerCase().trim();
  const ownAddress = getSmtpSettings()?.fromEmail ?? process.env.SMTP_FROM_EMAIL ?? "";
  const self = ownAddress.trim().toLowerCase();
  if (!from || from === self) return { kind: "ignored", note: "自己发的" };

  // 去掉夹带的原文引述，只保留客户这次写的内容
  const text = stripQuoted(input.text ?? "");

  // 已退订/硬退的地址：不再让 AI 回、不重新打开会话，
  // 但来信本身必须留痕（进收信箱），否则真实订单/复购会被静默吞掉
  const suppressed = await prisma.suppression.findUnique({ where: { email: from } });
  if (suppressed) {
    await prisma.inboxMail
      .create({
        data: {
          fromAddr: from,
          fromName: input.fromName?.trim() || null,
          subject: `[曾退订] ${input.subject || "(无主题)"}`,
          bodyText: text,
          messageId: input.messageId,
          receivedAt: input.date,
        },
      });
    return { kind: "inbox", note: `已退订地址来信（${suppressed.reason}），已进收信箱` };
  }

  // 1) 退信：只认真正由邮件系统发出的 DSN。
  //    客户把退信转发/内联给我们时，From 是客户自己——这种不能当退信，否则会误拉黑客户
  const fromIsBounceSender = /postmaster|mailer-daemon|mail-daemon/i.test(from);
  const bounce = input.bounce && fromIsBounceSender ? input.bounce : undefined;

  if (bounce) return recordBounce(input);

  // 自动回复（不在办公室/工单系统）先排除：很多自动回复会带"unsubscribe"脚注，
  // 不能让一封机器回复把真客户拉黑
  const autoHdr = String(input.autoSubmitted ?? "");
  if (/auto-(replied|generated)/i.test(autoHdr) || /out of office|automatic reply|自动回复/i.test(input.subject ?? "")) {
    return { kind: "ignored", note: "自动回复" };
  }

  // 邮件头 List-Unsubscribe 的 mailto 退订：主题 unsubscribe <token>
  const mailtoToken = parseUnsubSubject(input.subject ?? "");
  if (mailtoToken) {
    const target = await prisma.customer.findUnique({ where: { email: from } });
    if (target && verifyUnsubToken(target.id, mailtoToken)) {
      await applyUnsubscribe(target.id);
      return { kind: "unsubscribe", customerId: target.id, note: "mailto" };
    }
  }

  // 客户直接回「我要退订」：不管这个地址在不在客户表里，都收进黑名单
  // （客户可能换邮箱回、或从转发地址回）
  const unsubCfg = await getUnsubConfig();
  if (unsubCfg.enabled && looksLikeUnsubscribe(text, unsubCfg.keywords)) {
    const existing = await prisma.customer.findUnique({ where: { email: from } });
    if (existing) {
      // 把这句「我要退订」留在会话里，事后能查到原因
      const th = await prisma.thread.findFirst({
        where: { customerId: existing.id, closedAt: null },
        orderBy: { updatedAt: "desc" },
      });
      if (th) {
        await prisma.message
          .create({
            data: {
              customerId: existing.id,
              threadId: th.id,
              direction: "in",
              subject: input.subject,
              bodyText: text,
              fromAddr: from,
              toAddr: ownAddress,
              messageId: input.messageId,
              createdAt: input.date,
            },
          })
          .catch(() => {});
      }
      await applyUnsubscribe(existing.id);
    } else {
      await prisma.suppression.upsert({
        where: { email: from },
        update: { reason: "unsubscribe", source: "reply" },
        create: { email: from, reason: "unsubscribe", source: "reply" },
      });
    }
    return { kind: "unsubscribe", customerId: existing?.id, note: "reply" };
  }

  // 2) 自动回复（不在办公室 / 自动应答）
  const auto = (input.autoSubmitted ?? "").toLowerCase();
  if (auto && auto !== "no") return { kind: "ignored", note: `auto-submitted:${auto}` };

  // 3) 归并：先按 In-Reply-To / References 找原会话
  let customerId: number | null = null;
  let threadId: number | null = null;

  const refIds = [input.inReplyTo, ...(input.references ?? "").split(/\s+/)]
    .filter((s): s is string => Boolean(s))
    .map((s) => s.trim());

  for (const mid of refIds) {
    const prev = await prisma.message.findFirst({
      where: { messageId: mid },
      select: { customerId: true, threadId: true, campaignId: true, direction: true },
    });
    if (!prev?.customerId) continue;

    // 只认这个客户本人的邮箱：A 把邮件转给 B，B 回复不能被塞进 A 的会话
    const owner = await prisma.customer.findUnique({
      where: { id: prev.customerId },
      select: { email: true },
    });
    if (!owner || owner.email.toLowerCase() !== from) continue;

    customerId = prev.customerId;
    threadId = prev.threadId;

    // 回复归因：这封信回的是哪一批群发
    if (prev.direction === "out" && prev.campaignId) {
      await prisma.campaign
        .update({ where: { id: prev.campaignId }, data: { replied: { increment: 1 } } })
        .catch(() => {});
    }
    break;
  }

  // 4) 再按发件人找客户
  if (!customerId) {
    const byEmail = await prisma.customer.findUnique({ where: { email: from } });
    // 已软删的客户不再把来信塞回隐藏的会话，进收信箱让人决定
    if (byEmail && !byEmail.deletedAt) customerId = byEmail.id;
  }

  // 5) 不是客户、也不是回复：进收信箱，绝不自动建档（垃圾广告、朋友介绍都在这）
  if (!customerId) {
    await prisma.inboxMail
      .create({
        data: {
          fromAddr: from,
          fromName: input.fromName?.trim() || null,
          subject: input.subject || "(无主题)",
          bodyText: text,
          messageId: input.messageId,
          receivedAt: input.date,
        },
      })
      .catch(async (e) => {
        // 重复来信（同 Message-ID）直接忽略
        if (!String(e).includes("Unique")) throw e;
      });
    return { kind: "inbox", note: "陌生来信已进收信箱" };
  }

  // 6) 已有客户：一个客户只有一个会话，关了就用同一会话重新打开
  //    先做 10 分钟内重复来信去重（客户连点两次发送、或网关重试）
  const normalized = text.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 500);
  if (normalized) {
    const recent = await prisma.message.findFirst({
      where: {
        customerId,
        direction: "in",
        createdAt: { gt: new Date(Date.now() - 10 * 60 * 1000) },
      },
      orderBy: { createdAt: "desc" },
    });
    const recentNorm = (recent?.bodyText ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
      .slice(0, 500);
    if (recentNorm && recentNorm === normalized) {
      return { kind: "ignored", note: "10 分钟内重复来信，已跳过" };
    }
  }

  const existing = await prisma.thread.findUnique({ where: { customerId } });

  let targetThread: number;
  if (!existing || existing.closedAt) {
    targetThread = await recordInboundThread(prisma, customerId, input.subject);
  } else {
    targetThread = existing.id;
    await transitThread(prisma, targetThread, "inbound", {
      reason: "system:inbound",
      actor: "system",
    });
  }

  const msg = await prisma.message.create({
    data: {
      customerId,
      threadId: targetThread,
      direction: "in",
      subject: input.subject,
      bodyText: text,
      bodyHtml: input.html,
      fromAddr: from,
      toAddr: ownAddress,
      messageId: input.messageId,
      inReplyTo: input.inReplyTo,
      refs: input.references,
      rawPath: input.rawPath ?? null,
      createdAt: input.date,
    },
  });
  await attachToMessage(msg.id, input.attachments);

  await prisma.customer.update({
    where: { id: customerId },
    data: { lastReplyAt: input.date, lastActivityAt: input.date },
  });

  // 已经处于「待人工」时又来新消息：把最新问题顶到 aiNote，别让旧的挡住
  const after = await prisma.thread.findUnique({ where: { id: targetThread } });
  if (after?.stage === 4 && text) {
    await prisma.thread.update({
      where: { id: targetThread },
      data: { aiNote: text.slice(0, 200) },
    });
  }

  return { kind: "reply", customerId, threadId: targetThread ?? undefined };
}
