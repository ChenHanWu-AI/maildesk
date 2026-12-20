import { NextResponse } from "next/server";
import { z } from "zod";
import { getImapSettings, getSmtpSettings } from "@/lib/app-config";
import { isLocalRequest } from "@/lib/local-guard";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";

export const runtime = "nodejs";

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
});

const ALLOWED_PORTS = new Set([25, 465, 587, 2525, 143, 993]);

/** 只允许公网域名 + 常见邮件端口，挡住内网探测和任意端口 */
function assertSafeMailHost(host: string, port: number) {
  if (!host) throw new Error("缺主机");
  if (!ALLOWED_PORTS.has(port)) throw new Error(`端口 ${port} 不允许，只支持 25/465/587/2525/143/993`);
  if (!/^[a-z0-9.-]+$/i.test(host)) throw new Error("主机名不合法");
  if (/(^localhost$|\.local$|\.internal$|\.lan$)/i.test(host)) throw new Error("不允许本地主机");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) throw new Error("不允许 IP 地址");
}

/** 只测连接，不保存 */
export async function POST(req: Request) {
  if (!isLocalRequest(req)) {
    return NextResponse.json({ error: "只接受本机请求" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "参数不对" }, { status: 400 });

  const savedSmtp = getSmtpSettings();
  const incoming = parsed.data.smtp;
  // 改了主机但没重填密码：不要拿已存密码去连新主机
  if (savedSmtp && incoming?.host && incoming.host !== savedSmtp.host && !incoming.pass) {
    return NextResponse.json({
      smtp: { ok: false, error: "改了主机就要重新填密码（不会拿已存密码去连新主机）" },
      imap: { ok: true, error: "未测试" },
    });
  }
  // 没填密码 = 用已保存的密码；这时必须连已保存的主机，不能由调用方指定
  const usingSavedPass = Boolean(savedSmtp && !incoming?.pass);
  const host = usingSavedPass ? savedSmtp!.host : incoming?.host || "";
  const port = usingSavedPass ? savedSmtp!.port : (incoming?.port ?? 465);
  const secure = usingSavedPass ? savedSmtp!.secure : (incoming?.secure ?? true);
  const user = usingSavedPass ? savedSmtp!.user : (incoming?.user || "");
  const pass = usingSavedPass ? savedSmtp!.pass : (incoming?.pass || "");

  let smtp: { ok: boolean; error?: string };
  try {
    if (!host || !user) throw new Error("缺 SMTP 主机或账号");
    assertSafeMailHost(host, port);
    const t = nodemailer.createTransport({
      host,
      port,
      secure,
      requireTLS: !secure,
      auth: { user, pass },
      tls: { rejectUnauthorized: true },
      connectionTimeout: 12_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    await t.verify();
    smtp = { ok: true };
  } catch (e) {
    smtp = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  const savedImap = getImapSettings();
  const imapIn = parsed.data.imap;
  const imapUsingSavedPass = Boolean(savedImap && !imapIn?.pass);
  const imapHost = imapUsingSavedPass ? savedImap!.host : imapIn?.host || "";
  let imap: { ok: boolean; error?: string };
  if (!imapHost) {
    imap = { ok: true, error: "未填写 IMAP 时跳过" };
  } else {
    const imapPort = imapUsingSavedPass ? savedImap!.port : (imapIn?.port ?? 993);
    const imapSecure = imapUsingSavedPass ? savedImap!.secure : (imapIn?.secure ?? true);
    const imapUser = imapUsingSavedPass ? savedImap!.user : (imapIn?.user || "");
    const imapPass = imapUsingSavedPass ? savedImap!.pass : (imapIn?.pass || "");
    try {
      assertSafeMailHost(imapHost, imapPort);
      const c = new ImapFlow({
        host: imapHost,
        port: imapPort,
        secure: imapSecure,
        doSTARTTLS: imapSecure ? undefined : true,
        auth: { user: imapUser, pass: imapPass },
        logger: false,
        tls: { rejectUnauthorized: true },
        connectionTimeout: 12_000,
        greetingTimeout: 10_000,
      });
      await c.connect();
      await c.logout();
      imap = { ok: true };
    } catch (e) {
      imap = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  return NextResponse.json({ smtp, imap });
}
