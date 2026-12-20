import { NextResponse } from "next/server";
import { z } from "zod";
import { getKb, saveKb } from "@/lib/kb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ text: await getKb() });
}

const schema = z.object({ text: z.string().max(50000) });

export async function PUT(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "内容不合法" }, { status: 400 });
  await saveKb(parsed.data.text);
  return NextResponse.json({ saved: true, length: parsed.data.text.length });
}
