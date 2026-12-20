import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { prisma } from "@/lib/db";
import { absolutePath } from "@/lib/upload";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const attachmentId = Number(id);
  if (!Number.isInteger(attachmentId) || attachmentId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }

  const row = await prisma.attachment.findUnique({ where: { id: attachmentId } });
  if (!row) return NextResponse.json({ error: "附件不存在" }, { status: 404 });

  try {
    const buf = await readFile(absolutePath(row.storageKey));
    return new NextResponse(buf, {
      headers: {
        "Content-Type": row.mime,
        "Content-Length": String(buf.length),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.filename)}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "文件已丢失" }, { status: 410 });
  }
}
