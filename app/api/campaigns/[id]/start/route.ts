import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { smtpConfigured } from "@/lib/mail/send";

export const runtime = "nodejs";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const campaignId = Number(id);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }

  if (!smtpConfigured()) {
    return NextResponse.json(
      { error: "请检查发信邮箱、MAIL_SEND_ENABLED 和 UNSUBSCRIBE_SECRET" },
      { status: 400 },
    );
  }

  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) return NextResponse.json({ error: "批次不存在" }, { status: 404 });
  if (campaign.status !== "draft" && campaign.status !== "paused") {
    return NextResponse.json({ error: `当前状态 ${campaign.status} 不能启动` }, { status: 409 });
  }

  const pending = await prisma.campaignRecipient.count({
    where: { campaignId, status: "pending" },
  });
  if (pending === 0) {
    return NextResponse.json({ error: "没有待发送的收件人" }, { status: 400 });
  }

  // 抢占：并发点击只有一个能把 draft 改成 sending
  const updated = await prisma.campaign.updateMany({
    where: { id: campaignId, status: { in: ["draft", "paused"] } },
    data: { status: "sending" },
  });
  if (updated.count === 0) {
    return NextResponse.json({ error: "批次已被启动" }, { status: 409 });
  }

  return NextResponse.json({ started: true, pending });
}
