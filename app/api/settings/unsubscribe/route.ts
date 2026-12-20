import { NextResponse } from "next/server";
import { z } from "zod";
import { getUnsubConfig, saveUnsubConfig } from "@/lib/unsub-config";
import { isLocalRequest } from "@/lib/local-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getUnsubConfig());
}

const schema = z.object({
  enabled: z.boolean(),
  hint: z.string().max(500),
  keywords: z.array(z.string().max(40)).max(50),
});

export async function POST(req: Request) {
  if (!isLocalRequest(req)) {
    return NextResponse.json({ error: "只接受本机请求" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: `${issue?.path.join(".") ?? "参数"}：${issue?.message ?? "不对"}` },
      { status: 400 },
    );
  }
  const saved = await saveUnsubConfig(parsed.data);
  return NextResponse.json({ saved: true, config: saved });
}
