import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { textToHtml } from "@/lib/mail/send";

export const runtime = "nodejs";

const schema = z.object({
  subject: z.string().max(300).optional(),
  bodyText: z.string().max(20000).optional(),
});

/** 编辑草稿：只改主题/正文，改完仍是 draft */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const draftId = Number(id);
  if (!Number.isInteger(draftId) || draftId <= 0) {
    return NextResponse.json({ error: "id 不合法" }, { status: 400 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "参数不对" }, { status: 400 });

  const draft = await prisma.message.findUnique({ where: { id: draftId } });
  if (!draft || draft.status !== "draft") {
    return NextResponse.json({ error: "草稿不存在或已处理" }, { status: 404 });
  }

  const bodyText = parsed.data.bodyText ?? draft.bodyText ?? "";
  const updated = await prisma.message.update({
    where: { id: draftId },
    data: {
      subject: parsed.data.subject ?? draft.subject,
      bodyText,
      bodyHtml: textToHtml(bodyText),
    },
    select: { id: true, subject: true, bodyText: true },
  });

  return NextResponse.json({ saved: true, draft: updated });
}
