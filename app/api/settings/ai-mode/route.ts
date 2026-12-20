import { NextResponse } from "next/server";
import { z } from "zod";
import { getAiMode, setAiMode } from "@/lib/ai/mode";
import { isLocalRequest } from "@/lib/local-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ mode: await getAiMode() });
}

export async function POST(req: Request) {
  if (!isLocalRequest(req)) {
    return NextResponse.json({ error: "只接受本机请求" }, { status: 403 });
  }
  const parsed = z
    .object({ mode: z.enum(["auto", "draft"]) })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "参数不对" }, { status: 400 });
  await setAiMode(parsed.data.mode);
  return NextResponse.json({ saved: true, mode: parsed.data.mode });
}
