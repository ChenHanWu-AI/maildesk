import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

/** 丢弃 AI 草稿（不发送） */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const draftId = Number(id);
  if (!Number.isInteger(draftId) || draftId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }

  const draft = await prisma.message.findUnique({
    where: { id: draftId },
    select: { threadId: true },
  });
  const updated = await prisma.message.updateMany({
    where: { id: draftId, status: "draft" },
    data: { status: "discarded" },
  });
  if (updated.count === 0) {
    return NextResponse.json({ error: "草稿不存在或已处理" }, { status: 404 });
  }
  if (draft?.threadId) {
    await prisma.thread.update({
      where: { id: draft.threadId },
      data: { aiNote: "AI 草稿已丢弃，请人工处理" },
    });
  }
  return NextResponse.json({ discarded: true });
}
