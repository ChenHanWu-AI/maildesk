import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

/** 取消批次：还没发的全部作废，已发的不动 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const campaignId = Number(id);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }

  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) return NextResponse.json({ error: "批次不存在" }, { status: 404 });
  if (campaign.status === "done" || campaign.status === "cancelled") {
    return NextResponse.json({ error: "这个批次已经结束了" }, { status: 409 });
  }

  await prisma.$transaction(async (tx) => {
    await tx.campaignRecipient.updateMany({
      where: { campaignId, status: { in: ["pending", "sending"] } },
      data: { status: "skipped", error: "cancelled" },
    });
    await tx.campaign.update({ where: { id: campaignId }, data: { status: "cancelled" } });
  });

  return NextResponse.json({ cancelled: true });
}
