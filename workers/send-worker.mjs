/**
 * 发送 worker（M1-b）
 *
 * 没有 Redis 也能跑：队列就是 campaign_recipients 表，认领用
 * `FOR UPDATE SKIP LOCKED`，所以多开几个 worker 也不会重复发。
 * 以后要换 BullMQ，只需替换这个文件，认领语义保持一致。
 *
 * 启动：node --experimental-strip-types workers/send-worker.mjs
 */
import { PrismaClient } from "@prisma/client";
import { sendMail, smtpFromEnv, smtpConfigured } from "../lib/mail/send.ts";
import { markdownToHtml, markdownToText, htmlToText } from "../lib/markdown.ts";
import { renderTemplate, escapeHtml } from "../lib/template.ts";
import { getUnsubConfig } from "../lib/unsub-config.ts";
import { getSignature, getImapSettings, getSmtpSettings } from "../lib/app-config.ts";
import { withUnsubscribe } from "../lib/https-unsub.mjs";
import { recordOutboundThread, transitThread } from "../lib/transit.ts";
import { syncInbox } from "../lib/mail/imap.ts";
import { absolutePath, UPLOAD_DIR } from "../lib/upload.ts";
import { stat, unlink, readdir } from "node:fs/promises";
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

// 单实例锁：两个 worker 同时跑会重复收信/心跳，用一个锁文件挡住
const lockDir = path.join(process.env.DATA_DIR || process.cwd(), "run");
const lockPath = path.join(lockDir, "worker.lock");
mkdirSync(lockDir, { recursive: true });
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
for (let attempt = 0; attempt < 2; attempt++) {
  try {
    const fd = openSync(lockPath, "wx");
    writeSync(fd, String(process.pid));
    closeSync(fd);
    break;
  } catch {
    const old = Number(readFileSync(lockPath, "utf8").trim());
    if (old && pidAlive(old)) {
      log(`已有 worker 在跑（PID ${old}），本进程退出`);
      process.exit(0);
    }
    try {
      unlinkSync(lockPath);
    } catch {
      /* ignore */
    }
  }
}
process.on("exit", () => {
  try {
    if (readFileSync(lockPath, "utf8").trim() === String(process.pid)) unlinkSync(lockPath);
  } catch {
    /* ignore */
  }
});

// 进程级兜底：至少把栈打出来，便于定位
process.on("unhandledRejection", (e) => {
  console.error(new Date().toISOString(), "[worker] unhandledRejection", e);
  process.exit(1);
});
process.on("uncaughtException", (e) => {
  console.error(new Date().toISOString(), "[worker] uncaughtException", e);
  process.exit(1);
});
const prisma = new PrismaClient();
const INTERVAL_MS = Number(process.env.SEND_MIN_INTERVAL_MS ?? 5000);
const POLL_MS = Number(process.env.SEND_POLL_MS ?? 2000);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(...args) {
  console.log(new Date().toISOString(), "[send]", ...args);
}

/** 认领一条：SKIP LOCKED 保证并发 worker 不抢同一条；同时预生成 Message-ID */
async function claim(campaignId) {
  const messageId = `<${randomUUID()}@maildesk.local>`;
  const rows = await prisma.$queryRaw`
    UPDATE "CampaignRecipient" cr
       SET status = 'sending', attempts = cr.attempts + 1, "lockedAt" = now(),
           "messageId" = ${messageId}, "smtpStartedAt" = NULL
     WHERE cr.ctid = (
       SELECT ctid FROM "CampaignRecipient"
        WHERE "campaignId" = ${campaignId} AND status = 'pending'
        ORDER BY "customerId"
        LIMIT 1
        FOR UPDATE SKIP LOCKED
     )
     RETURNING cr."customerId" AS "customerId"
  `;
  return rows[0] ? { customerId: rows[0].customerId, messageId } : null;
}

/**
 * 回收崩溃留下的发送中：
 * - 没碰过 SMTP（smtpStartedAt 为空）→ 安全回 pending，次数用尽则 failed
 * - 碰过 SMTP → 结果不明，标 unknown，永不自动重发，等人核对
 */
async function reclaimStale() {
  const back = await prisma.$executeRaw`
    UPDATE "CampaignRecipient"
       SET status = 'pending', "lockedAt" = NULL
     WHERE status = 'sending' AND "lockedAt" < now() - interval '5 minutes'
       AND "smtpStartedAt" IS NULL AND attempts < 3
  `;
  const dead = await prisma.$executeRaw`
    UPDATE "CampaignRecipient"
       SET status = 'failed', "lockedAt" = NULL, error = 'stale: 超过重试次数'
     WHERE status = 'sending' AND "lockedAt" < now() - interval '5 minutes'
       AND "smtpStartedAt" IS NULL AND attempts >= 3
  `;
  const unknown = await prisma.$executeRaw`
    UPDATE "CampaignRecipient"
       SET status = 'unknown', "lockedAt" = NULL,
           error = 'stale: 已开始但不确认是否发出，请人工核对'
     WHERE status = 'sending' AND "lockedAt" < now() - interval '5 minutes'
       AND "smtpStartedAt" IS NOT NULL
  `;
  if (back || dead || unknown) log(`回收 stale：重排 ${back}，失败 ${dead}，待确认 ${unknown}`);
}

/**
 * SMTP 错误分四类，决定"整批暂停 / 该人失败 / 重试 / 待确认"：
 * - connection：账号或网络问题，跟收件人无关，必须暂停整批
 * - permanent：对方明确 5xx 拒收，这人失败，不重试
 * - temporary：4xx，稍后重试
 * - unknown：超时/断线，信可能已发出，不重发，标待确认
 */
function classifySmtpError(e) {
  const code = String(e?.code ?? "");
  const rc = Number(e?.responseCode ?? 0);
  if (["EAUTH", "ECONNECTION", "EDNS", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH"].includes(code)) {
    return "connection";
  }
  if (rc >= 500) return "permanent";
  if (rc >= 400) return "temporary";
  if (["ETIMEDOUT", "ESOCKET", "ECONNRESET", "EPIPE"].includes(code)) return "unknown";
  if (code === "EENVELOPE") return "temporary";
  return "unknown";
}

async function processOne(campaign) {
  const claimed = await claim(campaign.id);
  if (!claimed) {
    const left = await prisma.campaignRecipient.count({
      where: { campaignId: campaign.id, status: { in: ["pending", "sending"] } },
    });
    if (left === 0) {
      await prisma.campaign.update({
        where: { id: campaign.id },
        data: { status: "done" },
      });
      log(`campaign ${campaign.id} 完成`);
    }
    return false;
  }

  const { customerId, messageId } = claimed;
  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) {
    await prisma.campaignRecipient.update({
      where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
      data: { status: "failed", error: "customer not found" },
    });
    return true;
  }

  // 发之前再确认一遍状态：期间可能人工改过、或进了退订名单
  const suppressed = await prisma.suppression.findUnique({ where: { email: customer.email } });
  if (suppressed) {
    await prisma.campaignRecipient.update({
      where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
      data: { status: "skipped", error: `suppressed:${suppressed.reason}` },
    });
    return true;
  }
  if ((customer.stage !== 1 && customer.stage !== 2) || customer.deletedAt) {
    await prisma.campaignRecipient.update({
      where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
      data: { status: "skipped", error: `stage:${customer.stage}` },
    });
    log(`跳过 ${customer.email}：stage=${customer.stage}`);
    return true;
  }

  // 已发送·待回的客户，如果这中间已经回信了，就不能再发（避免"他回了你还发跟进"）
  if (customer.stage === 2) {
    const lastOut = await prisma.message.findFirst({
      where: { customerId, direction: "out", status: "sent" },
      orderBy: { createdAt: "desc" },
    });
    const replied = await prisma.message.findFirst({
      where: {
        customerId,
        direction: "in",
        ...(lastOut ? { createdAt: { gt: lastOut.createdAt } } : {}),
      },
    });
    if (replied) {
      await prisma.campaignRecipient.update({
        where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
        data: { status: "skipped", error: "already-replied" },
      });
      log(`跳过 ${customer.email}：已经回信了`);
      return true;
    }

    // 24 小时内刚被别的批次发过：不重复打扰（防止两批同时选中同一个人）
    const recent = await prisma.message.findFirst({
      where: {
        customerId,
        direction: "out",
        status: "sent",
        campaignId: { not: campaign.id },
        createdAt: { gte: new Date(Date.now() - 24 * 3600_000) },
      },
      select: { id: true },
    });
    // 结果不明的行也算"最近碰过"：宁可跳过，不能重复发。
    // 必须用 SQL 里的 now() 比较：lockedAt/smtpStartedAt 是 SQL 写的本地时间，
    // 拿 JS 的 UTC 时间去比会差 8 小时。
    const recentUnknown = await prisma.$queryRaw`
      SELECT "campaignId" FROM "CampaignRecipient"
       WHERE "customerId" = ${customerId}
         AND "campaignId" <> ${campaign.id}
         AND status = 'unknown'
         AND "smtpStartedAt" >= now() - interval '24 hours'
       LIMIT 1
    `;
    if (recent || recentUnknown.length > 0) {
      await prisma.campaignRecipient.update({
        where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
        data: { status: "skipped", error: "recently-sent" },
      });
      log(`跳过 ${customer.email}：24 小时内刚发过`);
      return true;
    }
  }

  // 幂等：这条批次如果已经给这个客户发过（SMTP 成功过），就不再发第二次
  const already = await prisma.message.findFirst({
    where: { campaignId: campaign.id, customerId, direction: "out", status: "sent" },
  });
  if (already) {
    await prisma.campaignRecipient.update({
      where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
      data: { status: "sent", error: "already-sent" },
    });
    log(`跳过 ${customer.email}：这批已经发过`);
    return true;
  }

  const vars = {
    name: customer.name ?? customer.email.split("@")[0],
    first_name: (customer.name ?? customer.email.split("@")[0]).split(" ")[0],
    email: customer.email,
    // 公司为空时用客户名兜底，避免渲染出 "Catalog for  " 这种双空格
    company: customer.company?.trim() || customer.name?.trim() || "your team",
    country: customer.country?.trim() || "your market",
    salutation: customer.salutation?.trim() || "",
    title: customer.title?.trim() || "",
    signature: getSignature(),
  };

  const subject = renderTemplate(campaign.subject, vars);
  let text = renderTemplate(campaign.bodyText ?? "", vars);
  // 退订提示来自后台配置；关闭或留空就不加
  const unsub = await getUnsubConfig();
  const hint = unsub.enabled ? renderTemplate(unsub.hint.trim(), vars) : "";
  if (hint && !/(unsubscribe|退订|取消订阅)/i.test(text)) {
    text += `\n\n---\n${hint}`;
  }

  // HTML 里的变量必须先转义：客户名带 & < > " 时不能把邮件结构弄坏
  const htmlVars = Object.fromEntries(
    Object.entries(vars).map(([k, v]) => [
      k,
      escapeHtml(v).replace(/\n/g, "<br>"),
    ]),
  );
  let html;
  if (campaign.bodyHtml && campaign.bodyHtml.trim()) {
    html = renderTemplate(campaign.bodyHtml, htmlVars);
    if (hint && !/(unsubscribe|退订|取消订阅)/i.test(html)) {
      html += `<p style="margin:16px 0 0;color:#9ca3af">---</p><p style="margin:0;color:#9ca3af">${escapeHtml(hint)}</p>`;
    }
  } else {
    html = markdownToHtml(text);
  }
  const plain = campaign.bodyHtml && campaign.bodyHtml.trim() ? htmlToText(html.replace(/<img\b[^>]*>/gi, (tag) => /<div lang="[a-zA-Z-]+"/i.test(html) ? (tag.match(/alt="([^"]*)"/i)?.[1] ?? "") : tag)) : markdownToText(text);

  const outgoing = withUnsubscribe(customer, getSmtpSettings()?.fromEmail, html, plain);

  // 批次附件：发送前确认文件还在，缺一个就整封失败（比发出半封好）
  const attachmentRows = await prisma.attachment.findMany({
    where: { campaignId: campaign.id },
  });

  // 正文引用的内嵌图必须都还在：缺一个就整封失败，别发出去一个破图
  for (const m of html.matchAll(/cid:img-(\d+)@maildesk/g)) {
    const id = Number(m[1]);
    if (!attachmentRows.some((a) => a.id === id)) {
      throw new Error(`内嵌图片丢失（#${id}），请重新插入后再发`);
    }
  }

  // 信一旦交给 SMTP 就置 true；catch 里据此决定"重试"还是"只留痕"
  let handedOff = false;

  try {
    const attachments = [];
    for (const a of attachmentRows) {
      const full = absolutePath(a.storageKey);
      try {
        await stat(full);
      } catch {
        throw new Error(`附件丢失：${a.filename}（${path.join(UPLOAD_DIR, a.storageKey)}）`);
      }
      attachments.push(
        a.cid
          ? { filename: a.filename, path: full, cid: a.cid, contentDisposition: "inline" }
          : { filename: a.filename, path: full },
      );
    }

    // 先记"已开始调 SMTP"：进程若在发送中崩溃，回收时就知道结果不明，不能重发
    await prisma.$executeRaw`
      UPDATE "CampaignRecipient"
         SET "smtpStartedAt" = now()
       WHERE "campaignId" = ${campaign.id} AND "customerId" = ${customerId}
    `;

    // 信一旦交给 SMTP，就再也不能当"没发"重试
    await sendMail({
      to: customer.email,
      subject,
      ...outgoing,
      attachments,
      messageId,
    });
    handedOff = true;

    // 先落"已发送"这一笔（单条 update，窗口最小），保证后面任何异常都不会重发
    await prisma.campaignRecipient
      .update({
        where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
        data: { status: "sent", messageId, sentAt: new Date() },
      })
      .catch(() => {});

    // 先开/复用会话，再把邮件挂上去；已发送·待回的客户属于"再发一批"，沿用原会话
    const threadId = await recordOutboundThread(prisma, customer.id, subject, {
      allowFollowUp: customer.stage === 2,
    });

    await prisma.$transaction(async (tx) => {
      const msg = await tx.message.create({
        data: {
          customerId: customer.id,
          threadId,
          campaignId: campaign.id,
          direction: "out",
          subject,
          bodyText: outgoing.text,
          bodyHtml: outgoing.html,
          fromAddr: smtpFromEnv().fromEmail,
          toAddr: customer.email,
          messageId: messageId || `<gen-${campaign.id}-${customer.id}-${Date.now()}@maildesk.local>`,
        },
      });

      // 附件挂一份到消息上，聊天里才能看到/下载
      if (attachmentRows.length) {
        await tx.attachment.createMany({
          data: attachmentRows.map((a) => ({
            messageId: msg.id,
            filename: a.filename,
            mime: a.mime,
            size: a.size,
            sha256: a.sha256,
            storageKey: a.storageKey,
            cid: a.cid,
          })),
        });
      }

      await tx.campaignRecipient.update({
        where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
        data: { status: "sent", messageId, sentAt: new Date() },
      });
      await tx.campaign.update({
        where: { id: campaign.id },
        data: { sent: { increment: 1 } },
      });
    });

    log(`已发 ${customer.email}`);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);

    // 已经投递成功的：记录失败也不重发，只留痕
    if (handedOff) {
      await prisma.campaignRecipient
        .update({
          where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
          data: { status: "sent", error: `sent-but-record-failed: ${message}`.slice(0, 300) },
        })
        .catch(() => {});
      log(`已发出但入库失败 ${customer.email}：${message.slice(0, 120)}`);
      await sleep(INTERVAL_MS);
      return true;
    }

    const row = await prisma.campaignRecipient.findUnique({
      where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
    });
    const attempts = row?.attempts ?? 1;
    const kind = classifySmtpError(e);

    // 认证/连接类错误：不是这个收件人的问题，立刻暂停整批，别把整份名单烧成 failed
    if (kind === "connection") {
      await prisma.campaign.update({
        where: { id: campaign.id },
        data: { status: "paused" },
      });
      await prisma.$executeRaw`
        UPDATE "CampaignRecipient"
           SET status = 'pending', "lockedAt" = NULL, "smtpStartedAt" = NULL,
               attempts = GREATEST(attempts - 1, 0),
               error = ${`smtp: ${message}`.slice(0, 300)}
         WHERE "campaignId" = ${campaign.id} AND "customerId" = ${customerId}
      `;
      log(`SMTP 认证/连接失败，批次已暂停：${message.slice(0, 120)}`);
      return true;
    }

    // 结果不明（超时/断线）：不重发，标待确认，等人核对
    if (kind === "unknown") {
      await prisma.campaignRecipient.update({
        where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
        data: {
          status: "unknown",
          error: `unknown: ${message}`.slice(0, 300),
        },
      });
      log(`结果不明，标待确认 ${customer.email}：${message.slice(0, 120)}`);
      await sleep(INTERVAL_MS);
      return true;
    }

    const permanent = kind === "permanent";
    await prisma.campaignRecipient.update({
      where: { campaignId_customerId: { campaignId: campaign.id, customerId } },
      data: {
        status: permanent ? "failed" : attempts >= 3 ? "failed" : "pending",
        error: message.slice(0, 300),
      },
    });
    if (permanent || attempts >= 3) {
      await prisma.campaign.update({
        where: { id: campaign.id },
        data: { failed: { increment: 1 } },
      });
    }
    log(`发送失败 ${customer.email}（第 ${attempts} 次，${kind}）：${message.slice(0, 120)}`);
  }

  await sleep(INTERVAL_MS);
  return true;
}

/** 上传后没建批次就放弃的孤儿附件：超过 24 小时清掉文件与记录 */
async function cleanupOrphans() {
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000);
  const orphans = await prisma.attachment.findMany({
    where: { campaignId: null, messageId: null, createdAt: { lt: cutoff } },
    select: { id: true, storageKey: true },
  });
  if (orphans.length === 0) return;

  // 先删记录、再删文件：中途崩溃最多留下没人引用的文件（下次 sweep 会清），
  // 不会留下"有记录、没文件"的坏数据（附件 410）。
  const ids = orphans.map((o) => o.id);
  await prisma.attachment.deleteMany({ where: { id: { in: ids } } });

  // 同一个文件可能被多条记录引用（同内容同文件名 → 同一个 storageKey），
  // 只有"全库再没有任何记录引用"时才删文件，否则会删掉在用的附件
  for (const o of orphans) {
    const stillUsed = await prisma.attachment.count({ where: { storageKey: o.storageKey } });
    if (stillUsed === 0) {
      await unlink(absolutePath(o.storageKey)).catch(() => {});
    }
  }

  log(`清理孤儿附件记录 ${orphans.length} 个`);
}

/**
 * 文件级回收：消息被删（清空记录、删客户）时附件记录会级联删除，
 * 但磁盘文件不会。这里扫 uploads，凡是没有记录引用、且超过 24 小时的文件就删。
 */
async function sweepFiles(maxAgeMs = 24 * 3600 * 1000) {
  const rows = await prisma.attachment.findMany({ select: { storageKey: true } });
  const keep = new Set(rows.map((r) => r.storageKey));
  // 原始 .eml 不在附件表里，但同样被 Message.rawPath 引用，不能当无主文件删
  const rawRows = await prisma.message.findMany({
    where: { rawPath: { not: null } },
    select: { rawPath: true },
  });
  for (const r of rawRows) {
    if (r.rawPath) keep.add(r.rawPath.replace(/\\/g, "/"));
  }
  const cutoff = Date.now() - maxAgeMs;
  let removed = 0;

  const walk = async (dir) => {
    let entries = [];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(full);
        continue;
      }
      const key = path.relative(UPLOAD_DIR, full).replace(/\\/g, "/");
      if (keep.has(key)) continue;
      try {
        const st = await stat(full);
        if (st.mtimeMs < cutoff) {
          await unlink(full);
          removed += 1;
        }
      } catch {
        // 忽略
      }
    }
  };

  await walk(UPLOAD_DIR);
  if (removed) log(`回收无主附件文件 ${removed} 个`);
}

/** AI 兜底：卡在「待处理」超过 deadline 的会话转人工 */
async function sweepAiTimeouts() {
  const stale = await prisma.thread.findMany({
    where: { stage: 3, closedAt: null, aiDeadlineAt: { lt: new Date() } },
    select: { id: true },
  });
  for (const t of stale) {
    try {
      await transitThread(prisma, t.id, "ai_timeout", { reason: "ai_timeout" });
      log(`AI 超时转人工 thread=${t.id}`);
    } catch (e) {
      log(`sweep 失败 thread=${t.id}: ${e instanceof Error ? e.message : e}`);
    }
  }
}

async function main() {
  log("worker ready", smtpConfigured() ? "sending enabled" : "sending disabled");
  log("IMAP 轮询间隔", `${Math.round(Number(process.env.IMAP_POLL_MS ?? 60000) / 1000)}s`);

  let lastReclaim = 0;
  let lastCleanup = 0;

  const imapEvery = Number(process.env.IMAP_POLL_MS ?? 60_000);

  // 收信独立跑，不被群发阻塞（同一时间只允许一个同步）
  if (getImapSettings()) {
    let imapBusy = false;
    const runSync = async () => {
      if (imapBusy) return;
      imapBusy = true;
      try {
        const r = await syncInbox();
        if (r.fetched > 0) log("IMAP 同步", JSON.stringify(r));
        await prisma.setting.upsert({
          where: { key: "imap:syncFinishedAt" },
          update: { value: { at: new Date().toISOString() } },
          create: { key: "imap:syncFinishedAt", value: { at: new Date().toISOString() } },
        });
      } catch (e) {
        log("IMAP 同步失败：", e instanceof Error ? e.message : String(e));
      } finally {
        imapBusy = false;
      }
    };

    setInterval(runSync, imapEvery);

    // 手动同步：API 只写 imap:syncRequestedAt，由 worker 这个唯一消费者执行
    let lastRequestSeen = 0;
    setInterval(async () => {
      try {
        const row = await prisma.setting.findUnique({ where: { key: "imap:syncRequestedAt" } });
        const at = row?.value?.at;
        if (!at) return;
        const t = new Date(at).getTime();
        if (Number.isFinite(t) && t > lastRequestSeen) {
          lastRequestSeen = t;
          await runSync();
        }
      } catch {
        /* 读标志失败不影响主循环 */
      }
    }, 2000);
  }

  // AI 超时兜底 + 心跳：也独立跑，否则群发 500 封时会被整段挡住
  setInterval(async () => {
    try {
      await sweepAiTimeouts();
    } catch (e) {
      log("AI 超时兜底失败：", e instanceof Error ? e.message : String(e));
    }
  }, 30000);

  setInterval(async () => {
    await prisma.setting
      .upsert({
        where: { key: "worker:heartbeat" },
        update: { value: { at: new Date().toISOString() } },
        create: { key: "worker:heartbeat", value: { at: new Date().toISOString() } },
      })
      .catch(() => {});
  }, 30000);


  for (;;) {
    try {
      if (Date.now() - lastReclaim > 60_000) {
        await reclaimStale();
        lastReclaim = Date.now();
      }
      if (Date.now() - lastCleanup > 10 * 60_000) {
        await cleanupOrphans();
        await sweepFiles();
        lastCleanup = Date.now();
      }

      // AI 超时兜底和心跳放在独立定时器里（见下面），群发 500 封时也不能停

      const campaigns = smtpConfigured() ? await prisma.campaign.findMany({ where: { status: "sending" } }) : [];
      for (const c of campaigns) {
        let progressed = true;
        while (progressed) {
          // 每封之前都过一遍闸门，否则一批就能把日上限/时段一次性冲过去
          const gate = await sendGate();
          if (!gate.ok) {
            const pending = await prisma.campaignRecipient.count({
              where: { campaignId: c.id, status: { in: ["pending", "sending"] } },
            });
            if (pending === 0) break; // 已经发完了，别把"完成"误标成"暂停"
            await prisma.campaign.update({ where: { id: c.id }, data: { status: "paused" } });
            log(`暂停批次「${c.name}」：${gate.reason}`);
            break;
          }


          progressed = await processOne(c);
          const fresh = await prisma.campaign.findUnique({ where: { id: c.id } });
          if (fresh?.status !== "sending") break;
        }
      }
    } catch (e) {
      log("循环出错：", e instanceof Error ? e.message : String(e));
    }
    await sleep(POLL_MS);
  }
}

/** 发送刹车：日上限、每小时上限、发送时段。设为 0 表示不限制 */
async function sendGate() {
  const dailyMax = Number(process.env.SEND_DAILY_MAX ?? 0);
  const hourlyMax = Number(process.env.SEND_HOURLY_MAX ?? 0);
  const hourFrom = Number(process.env.SEND_HOUR_FROM ?? 0);
  const hourTo = Number(process.env.SEND_HOUR_TO ?? 24);

  if (hourFrom !== 0 || hourTo !== 24) {
    const hour = new Date().getHours();
    if (hour < hourFrom || hour >= hourTo) {
      return { ok: false, reason: `不在发送时段（${hourFrom}:00–${hourTo}:00）` };
    }
  }

  if (dailyMax <= 0 && hourlyMax <= 0) return { ok: true };

  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const [today, lastHour] = await Promise.all([
    prisma.campaignRecipient.count({
      where: { status: "sent", sentAt: { gte: dayStart } },
    }),
    prisma.campaignRecipient.count({
      where: { status: "sent", sentAt: { gte: new Date(Date.now() - 3600_000) } },
    }),
  ]);

  if (dailyMax > 0 && today >= dailyMax) {
    return { ok: false, reason: `今天已发 ${today} 封，达到日上限 ${dailyMax}` };
  }
  if (hourlyMax > 0 && lastHour >= hourlyMax) {
    return { ok: false, reason: `最近一小时已发 ${lastHour} 封，达到小时上限 ${hourlyMax}` };
  }
  return { ok: true };
}

const shutdown = async () => {
  log("收到退出信号");
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

main();
