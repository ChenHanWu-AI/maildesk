import { NextResponse } from "next/server";
import { z } from "zod";
import { loadAppConfig, maskedConfig, saveAppConfig } from "@/lib/app-config";
import { isLocalRequest } from "@/lib/local-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(maskedConfig());
}

const schema = z.object({
  smtp: z
    .object({
      host: z.string().max(200).optional(),
      port: z.coerce.number().int().min(1).max(65535).optional(),
      secure: z.boolean().optional(),
      user: z.string().max(200).optional(),
      pass: z.string().max(300).optional(),
      fromEmail: z.string().max(320).optional(),
      fromName: z.string().max(120).optional(),
    })
    .optional(),
  imap: z
    .object({
      host: z.string().max(200).optional(),
      port: z.coerce.number().int().min(1).max(65535).optional(),
      secure: z.boolean().optional(),
      user: z.string().max(200).optional(),
      pass: z.string().max(300).optional(),
    })
    .optional(),
  ai: z
    .object({
      baseUrl: z.string().max(300).optional(),
      apiKey: z.string().max(300).optional(),
      model: z.string().max(120).optional(),
    })
    .optional(),
  signature: z.string().max(1000).optional(),
  clearSmtpPass: z.boolean().optional(),
  clearImapPass: z.boolean().optional(),
  clearAiKey: z.boolean().optional(),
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

  const current = loadAppConfig();
  const smtp = parsed.data.smtp
    ? { ...current.smtp, ...parsed.data.smtp, pass: parsed.data.smtp.pass || current.smtp?.pass || "" }
    : current.smtp;
  const imap = parsed.data.imap
    ? { ...current.imap, ...parsed.data.imap, pass: parsed.data.imap.pass || current.imap?.pass || "" }
    : current.imap;
  const ai = parsed.data.ai
    ? { ...current.ai, ...parsed.data.ai, apiKey: parsed.data.ai.apiKey || current.ai?.apiKey || "" }
    : current.ai;

  // 显式"清空密码"才真清空，避免留空被误解为清空
  if (parsed.data.clearSmtpPass && smtp) smtp.pass = "";
  if (parsed.data.clearImapPass && imap) imap.pass = "";
  if (parsed.data.clearAiKey && ai) ai.apiKey = "";

  saveAppConfig({
    smtp: smtp as never,
    imap: imap as never,
    ai: ai as never,
    signature: parsed.data.signature,
  });

  return NextResponse.json({ saved: true, config: maskedConfig() });
}
