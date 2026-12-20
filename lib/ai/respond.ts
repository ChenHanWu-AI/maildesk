import { prisma } from "../db.ts";
import { getKb } from "../kb.ts";
import { decide } from "./decide.ts";
import { sendMail, textToHtml } from "../mail/send.ts";
import { transitThread } from "../transit.ts";
import { STAGE } from "../stage.ts";
import { getAiMode } from "./mode.ts";
import { getSignature, getSmtpSettings } from "../app-config.ts";
import { randomUUID } from "node:crypto";

export interface RespondResult {
  hit: boolean;
  replied?: boolean;
  reason?: string;
  draftId?: number;
}

/**
 * AI 处理一条「待处理」会话：
 *   命中知识库 → 直接回信，会话回「等回复」
 *   没命中 → 不回复，写 aiNote，会话转「待人工」
 */
export async function respondToThread(threadId: number): Promise<RespondResult> {
  const thread = await prisma.thread.findUnique({
    where: { id: threadId },
    include: { customer: true },
  });
  if (!thread) return { hit: false, reason: "会话不存在" };
  if (thread.closedAt) return { hit: false, reason: "会话已关闭" };
  if (thread.stage !== STAGE.PROCESSING) {
    return { hit: false, reason: `会话不在待处理（stage=${thread.stage}）` };
  }

  // 客户可能已经退订/硬退：AI 一个字都不能再发
  const suppressed = await prisma.suppression.findUnique({
    where: { email: thread.customer.email },
  });
  if (suppressed) {
    await prisma.thread
      .update({
        where: { id: threadId },
        data: { stage: STAGE.HUMAN, waitingOn: "us", handler: "human", aiEnabled: false, aiNote: `已退订/硬退：${suppressed.reason}` },
      })
      .catch(() => {});
    await prisma.customer
      .updateMany({ where: { id: thread.customerId }, data: { stage: STAGE.HUMAN } })
      .catch(() => {});
    return { hit: false, reason: "客户在抑制名单里，AI 不发送" };
  }

  const inbound = await prisma.message.findFirst({
    where: { threadId, direction: "in" },
    orderBy: { createdAt: "desc" },
  });
  if (!inbound) return { hit: false, reason: "这条会话没有客户来信" };

  const doc = await getKb();
  if (!doc.trim()) {
    await transitThread(prisma, threadId, "ai_miss", {reason: "empty_knowledge_base", actor:"system:ai"});
    return {hit:false,reason:"知识库为空，请人工处理"};
  }
  const decision = await decide({
    doc,
    subject: inbound.subject ?? "",
    question: inbound.bodyText ?? "",
  });

  if (!decision.hit || !decision.answer) {
    await prisma.thread.update({
      where: { id: threadId },
      data: { aiNote: (inbound.bodyText ?? "").slice(0, 200) },
    });
    await transitThread(prisma, threadId, "ai_miss", {
      reason: decision.reason?.slice(0, 120) ?? "kb_no_hit",
      actor: "system:ai",
    });
    return { hit: false, reason: decision.reason };
  }

  // 答案里的数字必须能在文档里找到：防止模型"引用真实、数字编错"
  const numbers = (decision.answer.match(/\d[\d.,]*/g) ?? [])
    .map((n) => n.replace(/[.,]$/, ""))
    .filter((n) => n.length >= 2);
  const docNumbers = new Set((doc.match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]$/, "")));
  const invented = numbers.filter((n) => !docNumbers.has(n));
  if (invented.length > 0) {
    await prisma.thread.update({
      where: { id: threadId },
      data: { aiNote: `AI 答案里的数字文档中没有：${invented.join(", ")}`.slice(0, 300) },
    });
    await transitThread(prisma, threadId, "ai_miss", {
      reason: "answer_number_not_in_doc",
      actor: "system:ai",
    });
    return { hit: false, reason: "AI 答案包含文档里没有的数字，已转人工" };
  }

  const signature = getSignature();
  const text = `${decision.answer}\n\n${signature}`;
  const subject = /^re:/i.test(inbound.subject ?? "")
    ? (inbound.subject as string)
    : `Re: ${inbound.subject ?? "your inquiry"}`;

  // 发信前认领：只有把 aiAttempts 从 0 抢到 1 的那一次能发，并发第二次会被挡住
  const claim = await prisma.thread.updateMany({
    where: {
      id: threadId,
      stage: STAGE.PROCESSING,
      closedAt: null,
      aiEnabled: true,
      aiAttempts: 0,
    },
    data: { aiAttempts: 1 },
  });
  if (claim.count === 0) {
    // AI 被人工关掉了：不能静默卡在 3，明确转待人工并写原因
    const cur = await prisma.thread.findUnique({
      where: { id: threadId },
      select: { stage: true, aiEnabled: true },
    });
    if (cur?.stage === STAGE.PROCESSING && cur.aiEnabled === false) {
      await prisma.thread.update({
        where: { id: threadId },
        data: { aiNote: "人工已接管，AI 不再回复", aiDeadlineAt: null },
      });
      await transitThread(prisma, threadId, "ai_miss", {
        reason: "ai_disabled_by_human",
        actor: "system:ai",
      });
      return { hit: false, reason: "人工已接管，AI 不回复" };
    }
    return { hit: false, reason: "会话已被人工接管或另一路 AI 正在处理，本次不发送" };
  }

  // 认领之后、真正发信之前再确认一次：这中间人工可能刚接管
  const fresh = await prisma.thread.findUnique({
    where: { id: threadId },
    select: { stage: true, aiEnabled: true, closedAt: true },
  });
  if (!fresh || fresh.stage !== STAGE.PROCESSING || !fresh.aiEnabled || fresh.closedAt) {
    return { hit: false, reason: "发送前被人工接管，AI 放弃这封" };
  }

  // 草稿模式：只落库、不发送，等人点「发送」
  if ((await getAiMode()) === "draft") {
    const fromEmail = getSmtpSettings()?.fromEmail ?? "";
    const draft = await prisma.message.create({
      data: {
        customerId: thread.customerId,
        threadId,
        direction: "out",
        isAi: true,
        status: "draft",
        subject,
        bodyText: text,
        bodyHtml: textToHtml(text),
        fromAddr: fromEmail,
        toAddr: thread.customer.email,
        messageId: `<draft-${randomUUID()}@maildesk.local>`,
        inReplyTo: inbound.messageId,
        refs: inbound.messageId,
      },
    });
    await prisma.thread.update({
      where: { id: threadId },
      data: { aiAttempts: 0, aiDeadlineAt: null, aiNote: `AI 草稿待发送：${subject}` },
    });
    await transitThread(prisma, threadId, "ai_draft", {
      reason: "draft_mode",
      actor: "system:ai",
    });
    return { hit: true, replied: false, draftId: draft.id, reason: "draft_mode" };
  }

  let messageId: string;
  try {
    ({ messageId } = await sendMail({
      to: thread.customer.email,
      subject,
      text,
      html: textToHtml(text),
      headers: {
        "In-Reply-To": inbound.messageId,
        References: [inbound.messageId].join(" "),
      },
    }));
  } catch (e) {
    // 发信失败不能把会话卡在「AI 正在处理」：转待人工并留下原因
    await prisma.thread
      .update({
        where: { id: threadId },
        data: {
          stage: STAGE.HUMAN,
          waitingOn: "us",
          handler: "human",
          aiDeadlineAt: null,
          aiNote: `AI 发信失败：${e instanceof Error ? e.message : String(e)}`.slice(0, 300),
        },
      })
      .catch(() => {});
    await prisma.customer
      .updateMany({ where: { id: thread.customerId }, data: { stage: STAGE.HUMAN } })
      .catch(() => {});
    return { hit: false, reason: "AI 发信失败，已转待人工" };
  }

  await prisma.message.create({
    data: {
      customerId: thread.customerId,
      threadId,
      direction: "out",
      subject,
      bodyText: text,
      bodyHtml: textToHtml(text),
      fromAddr: getSmtpSettings()?.fromEmail ?? "",
      toAddr: thread.customer.email,
      messageId,
      inReplyTo: inbound.messageId,
      isAi: true,
      aiResult: { hit: true, quote: decision.quote ?? "" },
    },
  });

  await transitThread(prisma, threadId, "ai_hit", {
    reason: "kb_hit",
    actor: "system:ai",
  });

  return { hit: true, replied: true };
}
