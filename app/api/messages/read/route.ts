import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

const schema = z.object({ customerId: z.number().int().positive() });

/** 打开会话时把未读清零（客户端挂载后调用，避免预取误清） */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "参数不对" }, { status: 400 });

  const res = await prisma.thread.updateMany({
    where: { customerId: parsed.data.customerId, unread: { gt: 0 } },
    data: { unread: 0 },
  });
  return NextResponse.json({ cleared: res.count });
}
