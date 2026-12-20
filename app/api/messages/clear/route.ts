import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

const schema = z.object({ customerId: z.number().int().positive() });

/** 清空聊天记录：只删消息，客户和状态都保留（微信的"清空聊天记录"） */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "参数不对" }, { status: 400 });

  const { customerId } = parsed.data;
  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) return NextResponse.json({ error: "客户不存在" }, { status: 404 });

  const deleted = await prisma.message.deleteMany({ where: { customerId } });

  // 清空后没有消息了，状态回到「AI 托管」，避免挂着「待人工」却没有内容
  const before = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { stage: true },
  });

  await prisma.thread.updateMany({
    where: { customerId },
    data: { unread: 0, aiNote: null, aiDeadlineAt: null, stage: 2, waitingOn: "customer", handler: "ai", aiEnabled: true },
  });
  const changed = await prisma.customer.updateMany({
    where: { id: customerId, stage: { in: [2, 3, 4] } },
    data: { stage: 2 },
  });
  if (changed.count > 0 && before) {
    await prisma.stageHistory.create({
      data: {
        customerId,
        fromStage: before.stage,
        toStage: 2,
        reason: "manual:clear",
        actor: "user",
      },
    });
  }

  return NextResponse.json({ deleted: deleted.count });
}
