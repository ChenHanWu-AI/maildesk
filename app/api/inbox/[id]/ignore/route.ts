import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

/** 忽略一封陌生来信（垃圾广告等） */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const mailId = Number(id);
  if (!Number.isInteger(mailId) || mailId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }

  const res = await prisma.inboxMail.updateMany({
    where: { id: mailId, status: "new" },
    data: { status: "ignored" },
  });
  if (res.count === 0) {
    return NextResponse.json({ error: "这封已经处理过了" }, { status: 409 });
  }
  return NextResponse.json({ ignored: true });
}
