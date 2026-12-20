import { prisma } from "./db.ts";
import { transitCustomer } from "./transit.ts";

/**
 * 退订的唯一实现：写抑制名单 + 关会话 + 客户转关闭。
 * 被三个入口调用：退订页的按钮（Server Action）、RFC 8058 的一键退订（POST）、手工后台。
 */
export async function applyUnsubscribe(customerId: number): Promise<boolean> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, email: true, stage: true },
  });
  if (!customer) return false;

  await prisma.suppression.upsert({
    where: { email: customer.email },
    update: { reason: "unsubscribe", source: "link" },
    create: { email: customer.email, reason: "unsubscribe", source: "link" },
  });

  try {
    await transitCustomer(prisma, customerId, 6, {
      reason: "unsubscribe",
      actor: "customer",
    });
    await prisma.customer.update({
      where: { id: customerId },
      data: { closeReason: "unsubscribe" },
    });
  } catch {
    // 已经是成交/关闭：只记抑制名单，顺手关掉未结会话
    await prisma.thread.updateMany({
      where: { customerId, closedAt: null },
      data: { closedAt: new Date(), waitingOn: "none", handler: "human" },
    });
  }

  return true;
}
