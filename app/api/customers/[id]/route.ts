import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

const schema = z.object({
  name: z.string().max(120).optional(),
  salutation: z.string().max(40).optional(),
  title: z.string().max(120).optional(),
  company: z.string().max(200).optional(),
  country: z.string().max(80).optional(),
  note: z.string().max(2000).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
});

/** 通讯录里编辑客户资料（变量就是从这里取的） */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const customerId = Number(id);
  if (!Number.isInteger(customerId) || customerId <= 0) {
    return NextResponse.json({ error: "客户 id 不合法" }, { status: 400 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: `${issue?.path.join(".") ?? "字段"}：${issue?.message ?? "参数不对"}` },
      { status: 400 },
    );
  }

  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      data[key] = value.map((t) => t.trim()).filter(Boolean);
    } else {
      data[key] = value.trim() || null;
    }
  }
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "没有要保存的字段" }, { status: 400 });
  }

  const updated = await prisma.customer.update({
    where: { id: customerId },
    data,
    select: { id: true },
  });
  return NextResponse.json({ saved: true, id: updated.id });
}
