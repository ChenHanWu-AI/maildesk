import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSmtpSettings } from "@/lib/app-config";
import { STAGE } from "@/lib/stage";


export const runtime = "nodejs";

/** 收信箱来信 → 转为正式客户（建客户 + 会话 + 消息） */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const mailId = Number(id);
  if (!Number.isInteger(mailId) || mailId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }

  const mail = await prisma.inboxMail.findUnique({ where: { id: mailId } });
  if (!mail) return NextResponse.json({ error: "来信不存在" }, { status: 404 });
  if (mail.status !== "new") {
    return NextResponse.json({ error: "这封已经处理过了" }, { status: 409 });
  }

  const existing = await prisma.customer.findUnique({ where: { email: mail.fromAddr } });
  if (existing) {
    return NextResponse.json({ error: "这个邮箱已经是客户了" }, { status: 409 });
  }

  const subject = mail.subject || "(无主题)";
  const threadKey = subject.toLowerCase().replace(/^(re|fwd):\s*/g, "").trim().slice(0, 180);

  const result = await prisma.$transaction(async (tx) => {
    const customer = await tx.customer.create({
      data: {
        email: mail.fromAddr,
        name: mail.fromName?.trim() || mail.fromAddr.split("@")[0],
        source: "收信箱转入",
        stage: STAGE.HUMAN,
        lastReplyAt: mail.receivedAt,
        lastActivityAt: mail.receivedAt,
      },
    });
    const thread = await tx.thread.create({
      data: {
        customerId: customer.id,
        subject,
        threadKey,
        stage: STAGE.HUMAN,
        waitingOn: "us",
        handler: "human",
        lastInboundAt: mail.receivedAt,
        unread: 1,
      },
    });
    await tx.message.create({
      data: {
        customerId: customer.id,
        threadId: thread.id,
        direction: "in",
        subject,
        bodyText: mail.bodyText,
        fromAddr: mail.fromAddr,
        toAddr: getSmtpSettings()?.fromEmail ?? "",
        messageId: mail.messageId,
        createdAt: mail.receivedAt,
      },
    });
    await tx.stageHistory.create({
      data: {
        customerId: customer.id,
        threadId: thread.id,
        fromStage: 0,
        toStage: STAGE.HUMAN,
        reason: "inbox:convert",
        actor: "user",
      },
    });
    await tx.inboxMail.update({
      where: { id: mailId },
      data: { status: "converted", customerId: customer.id },
    });
    return customer.id;
  });

  // 转成客户后先放「待人工」：陌生询盘要不要让 AI 回，由人决定（不自动发信）
  return NextResponse.json({ customerId: result, converted: true });
}
