import { NextResponse } from "next/server";
import { z } from "zod";
import { addCustomers, suppressedEmails } from "@/lib/repo";
import { normalizeEmail, guessCountry } from "@/lib/import/parse";

export const runtime = "nodejs";

const schema = z.object({
  source: z.string().max(200).default("手动导入"),
  counts: z
    .object({
      total: z.number().int().min(0).optional(),
      invalid: z.number().int().min(0).optional(),
      suppressed: z.number().int().min(0).optional(),
    })
    .optional(),
  rows: z
    .array(
      z.object({
        email: z.string(),
        name: z.string().default(""),
        address: z.string().default(""),
        company: z.string().default(""),
      }),
    )
    .max(5000),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "数据格式不对" }, { status: 400 });
  }

  // 服务端二次校验：前端传来的东西一律不信
  // preview 阶段过滤过一次，但 commit 是独立请求，必须重新拉抑制名单
  const suppressed = await suppressedEmails();
  const rows = [];
  let skippedSuppressed = 0;
  for (const row of parsed.data.rows) {
    const norm = normalizeEmail(row.email);
    if (!norm.ok) continue;
    if (suppressed.has(norm.email)) {
      skippedSuppressed += 1;
      continue;
    }
    rows.push({
      email: norm.email,
      name: row.name.trim() || norm.email.split("@")[0]!,
      address: row.address,
      company: row.company,
      country: guessCountry(row.address),
    });
  }

  const added = await addCustomers(rows, parsed.data.source, parsed.data.counts);
  return NextResponse.json({
    added,
    received: parsed.data.rows.length,
    skippedSuppressed,
  });
}
