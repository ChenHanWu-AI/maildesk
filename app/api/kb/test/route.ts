import { NextResponse } from "next/server";
import { z } from "zod";
import { getKb } from "@/lib/kb";
import { decide } from "@/lib/ai/decide";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({ question: z.string().min(2).max(2000) });

/** 知识库试答：只判定，不发信，方便调文档 */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "问题太短" }, { status: 400 });

  try {
    const doc = await getKb();
    const decision = await decide({ doc, subject: "测试", question: parsed.data.question });
    return NextResponse.json({
      hit: decision.hit,
      answer: decision.answer ?? null,
      quote: decision.quote ?? null,
      reason: decision.reason ?? null,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "AI 调用失败" },
      { status: 500 },
    );
  }
}
