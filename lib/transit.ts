/**
 * 状态迁移（唯一入口）
 *
 * 并发约定：
 *   1. 任何改动客户状态的事务，第一步都先 SELECT ... FOR UPDATE 锁住客户行
 *   2. 锁的顺序固定：先客户、后会话（避免死锁）
 *   3. 会话更新仍做 CAS（WHERE stage = 读到的值），作为第二道防线
 *   4. 派生状态在锁内计算并写回，避免"两个线程各自重算、后写覆盖先写"
 */
import type { PrismaClient } from "@prisma/client";
import {
  nextThreadStage,
  deriveCustomerStage,
  STAGE,
  type CustomerStage,
  type ThreadEvent,
  dimensionsFor,
  type ThreadStage,
} from "./stage.ts";

export type Db = PrismaClient;
type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

export class StageConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StageConflictError";
  }
}

/** 锁住客户行。所有状态变更必须先拿这把锁，否则派生会丢更新。 */
async function lockCustomer(tx: Tx, customerId: number): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM "Customer" WHERE id = ${customerId} FOR UPDATE
  `;
  if (rows.length === 0) {
    throw new StageConflictError(`客户 ${customerId} 不存在`);
  }
}

/** 会话状态迁移：inbound / ai_hit / ai_miss / ai_timeout / human_reply */
export async function transitThread(
  db: Db,
  threadId: number,
  event: ThreadEvent,
  opts: { reason?: string; actor?: string } = {},
) {
  return db.$transaction(async (tx) => {
    const probe = await tx.thread.findUnique({
      where: { id: threadId },
      select: { customerId: true },
    });
    if (!probe) throw new StageConflictError(`会话 ${threadId} 不存在`);

    await lockCustomer(tx, probe.customerId);

    // 拿到锁之后重读：这期间别人可能已经改过
    const thread = await tx.thread.findUnique({ where: { id: threadId } });
    if (!thread) throw new StageConflictError(`会话 ${threadId} 不存在`);
    if (thread.closedAt) {
      throw new StageConflictError("会话已关闭，不能再流转（客户已成交/关闭）");
    }

    const from = thread.stage as ThreadStage;
    const to = nextThreadStage(from, event); // 非法事件在这里抛错

    const budget = Number(process.env.AI_BUDGET_MS ?? 45000);
    const dims =
      event === "ai_hit"
        ? { waitingOn: "customer" as const, handler: "ai" as const }
        : event === "human_reply"
          ? { waitingOn: "customer" as const, handler: "human" as const }
          : event === "ai_miss" || event === "ai_timeout" || event === "ai_draft"
            ? { waitingOn: "us" as const, handler: "human" as const }
            : event === "inbound"
              ? to === STAGE.PROCESSING
                ? { waitingOn: "us" as const, handler: "ai" as const }
                : { waitingOn: "us" as const, handler: "human" as const }
              : dimensionsFor(to, thread.aiEnabled);
    const updated = await tx.thread.updateMany({
      where: { id: threadId, stage: from, closedAt: null },
      data: {
        stage: to,
        waitingOn: dims.waitingOn,
        handler: dims.handler,
        updatedAt: new Date(),
        ...(event === "inbound"
          ? {
              unread: { increment: 1 },
              lastInboundAt: new Date(),
              ...(to === STAGE.PROCESSING
                ? {
                    aiDeadlineAt: new Date(Date.now() + Number(process.env.AI_BUDGET_MS ?? 45000)),
                    aiAttempts: 0,
                  }
                : {}),
            }
          : {}),
        ...(event === "human_reply" ? { lastOutboundAt: new Date(), aiDeadlineAt: null } : {}),
        ...(event === "ai_hit"
          ? { lastOutboundAt: new Date(), aiNote: null, aiDeadlineAt: null }
          : {}),
        ...(event === "ai_miss" || event === "ai_timeout" ? { aiDeadlineAt: null } : {}),
      },
    });

    if (updated.count === 0) {
      throw new StageConflictError(
        `会话 ${threadId} 状态已被其他操作修改（期望 ${from}），本次 ${event} 未生效`,
      );
    }

    await tx.stageHistory.create({
      data: {
        customerId: thread.customerId,
        threadId,
        fromStage: from,
        toStage: to,
        reason: opts.reason ?? event,
        actor: opts.actor ?? "system",
      },
    });

    const customerStage = await recomputeCustomerStage(tx, thread.customerId);
    return { from, to, customerStage };
  });
}

/** 客户派生状态：锁内计算，避免并发丢更新 */
export async function recomputeCustomerStage(tx: Tx, customerId: number): Promise<CustomerStage> {
  await lockCustomer(tx, customerId);

  const customer = await tx.customer.findUnique({
    where: { id: customerId },
    select: { stage: true },
  });
  if (!customer) throw new StageConflictError(`客户 ${customerId} 不存在`);

  const threads = await tx.thread.findMany({
    where: { customerId, closedAt: null },
    select: { stage: true },
  });

  const current = customer.stage as CustomerStage;
  const next = deriveCustomerStage(
    current,
    threads.map((t) => t.stage as ThreadStage),
  );

  if (next !== current) {
    await tx.customer.update({ where: { id: customerId }, data: { stage: next } });
  }
  return next;
}

/** 群发成功：开一条"等回复"会话，把客户从空白推进到等回复（同事务、锁内） */
export async function recordOutboundThread(
  db: Db,
  customerId: number,
  subject: string,
  opts: { allowFollowUp?: boolean } = {},
): Promise<number> {
  return db.$transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    const customer = await tx.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new StageConflictError(`客户 ${customerId} 不存在`);
    const canSend =
      customer.stage === STAGE.BLANK ||
      (opts.allowFollowUp === true && customer.stage === STAGE.WAITING);
    if (!canSend) {
      throw new StageConflictError(`客户状态是 ${customer.stage}，不能作为群发目标`);
    }

    const threadKey = subject.toLowerCase().replace(/^(re|fwd):\s*/g, "").trim().slice(0, 180);
    // 一个客户只有一个会话；再次群发时沿用原会话、不改主题
    const existing = await tx.thread.findUnique({ where: { customerId } });
    const thread = existing
      ? await tx.thread.update({
          where: { id: existing.id },
          data: {
            closedAt: null,
            reopened: true,
            stage: STAGE.WAITING,
            waitingOn: "customer",
            handler: "ai",
            lastOutboundAt: new Date(),
          },
        })
      : await tx.thread.create({
          data: {
            customerId,
            subject,
            threadKey,
            stage: STAGE.WAITING,
            waitingOn: "customer",
            handler: "ai",
            lastOutboundAt: new Date(),
          },
        });

    const now = new Date();
    const moved = await tx.customer.updateMany({
      where: { id: customerId, stage: { in: [STAGE.BLANK, STAGE.WAITING] } },
      data: {
        stage: STAGE.WAITING,
        lastSentAt: now,
        lastActivityAt: now,
        updatedAt: now,
      },
    });
    if (moved.count === 0) throw new StageConflictError("客户状态已被其他操作修改，请刷新");

    await tx.stageHistory.create({
      data: {
        customerId,
        threadId: thread.id,
        fromStage: customer.stage,
        toStage: STAGE.WAITING,
        reason: opts.allowFollowUp ? "system:send:followup" : "system:send",
        actor: "system",
      },
    });

    return thread.id;
  });
}

/** 收到来信：复用同主题会话（已关闭就重新打开），没有才新建 */
export async function recordInboundThread(
  db: Db,
  customerId: number,
  subject: string,
): Promise<number> {
  return db.$transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    const customer = await tx.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new StageConflictError(`客户 ${customerId} 不存在`);

    const threadKey = subject.toLowerCase().replace(/^(re|fwd):\s*/g, "").trim().slice(0, 180);
    const budget = Number(process.env.AI_BUDGET_MS ?? 45000);

    const existing = await tx.thread.findUnique({ where: { customerId } });

    const thread = existing
      ? await tx.thread.update({
          where: { id: existing.id },
          data: {
            closedAt: null,
            reopened: true,
            stage: STAGE.HUMAN,
            waitingOn: "us",
            handler: "human",
            subject,
            unread: { increment: 1 },
            lastInboundAt: new Date(),
            aiDeadlineAt: null,
          },
        })
      : await tx.thread.create({
          data: {
            customerId,
            subject,
            threadKey,
            stage: STAGE.HUMAN,
            waitingOn: "us",
            handler: "human",
            lastInboundAt: new Date(),
            unread: 1,
          },
        });

    const from = customer.stage as CustomerStage;
    await tx.customer.updateMany({
      where: { id: customerId },
      data: {
        stage: deriveCustomerStage(from, [STAGE.HUMAN]),
        lastReplyAt: new Date(),
        lastActivityAt: new Date(),
        updatedAt: new Date(),
      },
    });

    await tx.stageHistory.create({
      data: {
        customerId,
        threadId: thread.id,
        fromStage: from,
        toStage: STAGE.HUMAN,
        reason: existing ? "system:inbound:reopen" : "system:inbound",
        actor: "system",
      },
    });

    return thread.id;
  });
}

/**
 * 人工改状态（会话右上角下拉）
 * - 标成交/关闭：同事务关闭所有未结会话
 * - 改成 1/2/3/4：只在没有未结会话时允许，否则拒绝（避免"客户 1 / 会话 4"的矛盾）
 * - 结果态只能通过"重新激活 → 空白"离开
 */
export async function transitCustomer(
  db: Db,
  customerId: number,
  to: CustomerStage,
  opts: { expectedStage?: CustomerStage; reason?: string; actor?: string } = {},
) {
  return db.$transaction(async (tx) => {
    await lockCustomer(tx, customerId);

    const customer = await tx.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new StageConflictError(`客户 ${customerId} 不存在`);

    const from = customer.stage as CustomerStage;
    if (opts.expectedStage && opts.expectedStage !== from) {
      throw new StageConflictError(
        `页面上的状态已过期（页面 ${opts.expectedStage}，库里 ${from}），请刷新后重试`,
      );
    }

    const isTerminal = from === STAGE.WON || from === STAGE.CLOSED;
    if (isTerminal && to !== STAGE.BLANK) {
      throw new StageConflictError("成交/关闭是结果态，只能重新激活回「未发送」");
    }

    // 3 是 AI 处理中的内部状态，只能由收信/超时自动流转
    if (to === STAGE.PROCESSING) {
      throw new StageConflictError("「AI 处理中」是系统自动状态，不能手动设置");
    }

    const openThreads = await tx.thread.count({
      where: { customerId, closedAt: null },
    });

    const closing = to === STAGE.WON || to === STAGE.CLOSED;
    if (!closing && openThreads > 0) {
      throw new StageConflictError(
        `这个客户还有 ${openThreads} 条未结会话，请先在会话里回复/处理，或直接标记成交/关闭`,
      );
    }

    if (closing) {
      await tx.thread.updateMany({
        where: { customerId, closedAt: null },
        data: { closedAt: new Date(), waitingOn: "none", handler: "human" },
      });
    }

    const updated = await tx.customer.updateMany({
      where: { id: customerId, stage: from },
      data: { stage: to, updatedAt: new Date() },
    });
    if (updated.count === 0) throw new StageConflictError("状态已被其他操作修改，请刷新");

    await tx.stageHistory.create({
      data: {
        customerId,
        threadId: null,
        fromStage: from,
        toStage: to,
        reason: opts.reason ?? "manual",
        actor: opts.actor ?? "user",
      },
    });
    return { from, to };
  }, { isolationLevel: "ReadCommitted" });
}
