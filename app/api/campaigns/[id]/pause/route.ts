import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

/** 暂停发送：worker 每发完一封会重读状态，所以最多再发一封就停 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const campaignId = Number(id);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }

  const res = await prisma.campaign.updateMany({
    where: { id: campaignId, status: "sending" },
    data: { status: "paused" },
  });
  if (res.count === 0) {
    return NextResponse.json({ error: "这个批次当前不在发送中" }, { status: 409 });
  }
  return NextResponse.json({ paused: true });
}
