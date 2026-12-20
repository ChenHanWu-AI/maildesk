import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { sendMail } from "@/lib/mail/send";

export const runtime = "nodejs";

/** 发送 AI 草稿：发送前做完全部检查，失败保留草稿 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const draftId = Number(id);
  if (!Number.isInteger(draftId) || draftId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }

  const draft = await prisma.message.findUnique({ where: { id: draftId } });
  if (!draft || draft.status !== "draft") {
    return NextResponse.json({ error: "草稿不存在或已处理" }, { status: 404 });
  }

  // 1. 客户退订了没
  const suppressed = await prisma.suppression.findUnique({ where: { email: draft.toAddr } });
  if (suppressed) {
    return NextResponse.json({ error: "客户已退订，不能发送这封草稿" }, { status: 409 });
  }

  // 2. 会话关了没
  if (draft.threadId) {
    const thread = await prisma.thread.findUnique({
      where: { id: draft.threadId },
      select: { closedAt: true },
    });
    if (thread?.closedAt) {
      return NextResponse.json({ error: "会话已关闭，不能发送这封草稿" }, { status: 409 });
    }
  }

  // 3. 是否已经有人工/更新的外发：草稿过期
  if (draft.customerId) {
    const newer = await prisma.message.findFirst({
      where: {
        customerId: draft.customerId,
        direction: "out",
        status: "sent",
        createdAt: { gt: draft.createdAt },
      },
      select: { id: true },
    });
    if (newer) {
      return NextResponse.json({ error: "已经有更新的外发邮件，这封草稿已过期" }, { status: 409 });
    }
  }

  try {
    const { messageId } = await sendMail({
      to: draft.toAddr,
      subject: draft.subject ?? "",
      text: draft.bodyText ?? "",
      html: draft.bodyHtml ?? "",
      headers: draft.inReplyTo
        ? { "In-Reply-To": draft.inReplyTo, References: draft.inReplyTo }
        : undefined,
    });

    await prisma.message.update({
      where: { id: draftId },
      data: { status: "sent", messageId, createdAt: new Date() },
    });
    if (draft.threadId) {
      await prisma.thread.update({
        where: { id: draft.threadId },
        data: { aiNote: "AI 草稿已发送" },
      });
    }
    return NextResponse.json({ sent: true, messageId });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "发送失败" },
      { status: 502 },
    );
  }
}
