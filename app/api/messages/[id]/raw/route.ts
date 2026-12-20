import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { prisma } from "@/lib/db";
import { absolutePath } from "@/lib/upload";

export const runtime = "nodejs";

/** 下载/查看原始 .eml（解析出问题时用） */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const messageId = Number(id);
  if (!Number.isInteger(messageId) || messageId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }

  const msg = await prisma.message.findUnique({
    where: { id: messageId },
    select: { rawPath: true },
  });
  if (!msg?.rawPath) {
    return NextResponse.json({ error: "这封没有保存原文" }, { status: 404 });
  }

  try {
    const buf = await readFile(absolutePath(msg.rawPath));
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "content-type": "message/rfc822",
        "content-disposition": `inline; filename="message-${messageId}.eml"`,
      },
    });
  } catch {
    return NextResponse.json({ error: "原文文件不在了" }, { status: 404 });
  }
}
