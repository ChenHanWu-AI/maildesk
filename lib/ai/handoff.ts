import { prisma } from "../db.ts";
import { respondToThread } from "./respond.ts";
import { recomputeCustomerStage } from "../transit.ts";
import { STAGE } from "../stage.ts";

export interface HandoffResult {
  tried: boolean;
  hit?: boolean;
  reason?: string;
}

/**
 * 人工点「AI 托管」：
 *   - 如果最后一条是客户来信 → 置为处理中，让 AI 当场试答
 *   - 如果最后一条是我们发的 → 只切状态，等客户下封来信再交给 AI
 */
export async function handToAi(customerId: number): Promise<HandoffResult> {
  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw new Error("客户不存在");
  if (customer.stage === STAGE.CLOSED) throw new Error("已关闭的客户，先重新激活");
  if (customer.stage === STAGE.WON) throw new Error("已成交的客户，先改回「待人工」再交给 AI");

  const thread = await prisma.thread.findFirst({
    where: { customerId, closedAt: null },
    orderBy: { updatedAt: "desc" },
  });

  if (!thread) throw new Error("这个客户还没有会话，先发一封信或从收信箱转入");

  const last = await prisma.message.findFirst({
    where: { customerId },
    orderBy: { createdAt: "desc" },
  });

  // 没有待回复的客户消息：只切状态，但必须把 aiEnabled 打开，
  // 否则客户下封信进来时 AI 会被自己拦住，永远转待人工
  if (!last || last.direction !== "in") {
    await prisma.thread.update({
      where: { id: thread.id },
      data: { stage: STAGE.WAITING, waitingOn: "customer", handler: "ai", aiEnabled: true, aiDeadlineAt: null },
    });
    await recomputeCustomerStage(prisma, customerId);
    return { tried: false, reason: "没有待回复的消息，已设为 AI 托管" };
  }

  // 有待回复消息：让 AI 当场试答
  // 注意：人工回复时会把 aiEnabled 置 false，这里必须显式打开，否则 AI 会拒绝
  const keepClaim = thread.stage === STAGE.PROCESSING && thread.aiAttempts > 0;
  await prisma.thread.update({
    where: { id: thread.id },
    data: {
      aiEnabled: true,
      stage: STAGE.PROCESSING,
      // 已经有另一路 AI 抢到令牌时不要清零，否则会放行第二封
      ...(keepClaim ? {} : { aiAttempts: 0 }),
      aiDeadlineAt: new Date(Date.now() + Number(process.env.AI_BUDGET_MS ?? 45000)),
    },
  });
  await prisma.customer.update({ where: { id: customerId }, data: { stage: STAGE.PROCESSING } });

  const r = await respondToThread(thread.id);
  return { tried: true, hit: r.hit, reason: r.reason };
}
