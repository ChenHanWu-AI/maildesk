import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

const schema = z.object({
  campaignId: z.number().int().positive(),
  customerId: z.number().int().positive(),
  action: z.enum(["sent", "pending"]),
});

/**
 * 人工核对"结果不明"的发送：
 * - sent：确认已发出，补记 sent（不再补 Message，避免编造不存在的正文）
 * - pending：确认没发出，放回队列重发
 */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "参数不对" }, { status: 400 });
  const { campaignId, customerId, action } = parsed.data;

  const updated = await prisma.campaignRecipient.updateMany({
    where: { campaignId, customerId, status: "unknown" },
    data:
      action === "sent"
        ? { status: "sent", sentAt: new Date(), error: null, lockedAt: null }
        : {
            status: "pending",
            lockedAt: null,
            smtpStartedAt: null,
            attempts: 0,
            error: null,
          },
  });
  if (updated.count === 0) {
    return NextResponse.json({ error: "这条已经处理过了" }, { status: 409 });
  }

  if (action === "sent") {
    await prisma.campaign.update({
      where: { id: campaignId },
      data: { sent: { increment: 1 } },
    });
  }

  return NextResponse.json({ ok: true, action });
}
