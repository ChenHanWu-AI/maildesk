import nodemailer, { type Transporter } from "nodemailer";
import { getSmtpSettings } from "../app-config.ts";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  fromEmail: string;
  fromName: string;
  replyTo?: string;
}

export function smtpConfigured(): boolean {
  if ((process.env.UNSUBSCRIBE_SECRET?.length ?? 0) < 32) return false;
  return process.env.MAIL_SEND_ENABLED === "true" && Boolean(getSmtpSettings());
}

export function smtpFromEnv(): SmtpConfig {
  const configured = getSmtpSettings();
  if (configured) return { ...configured, replyTo: process.env.SMTP_REPLY_TO || undefined };
  const host = process.env.SMTP_HOST;
  const fromEmail = process.env.SMTP_FROM_EMAIL;
  if (!host || !fromEmail) throw new Error("SMTP 未配置：缺 SMTP_HOST / SMTP_FROM_EMAIL");

  return {
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    user: process.env.SMTP_USER || undefined,
    pass: process.env.SMTP_PASS || undefined,
    fromEmail,
    fromName: process.env.SMTP_FROM_NAME ?? "MailDesk",
    replyTo: process.env.SMTP_REPLY_TO || undefined,
  };
}

let cached: Transporter | null = null;

export function getTransport(cfg = smtpFromEnv()): Transporter {
  if (cached) return cached;
  cached = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass ?? "" } : undefined,
    tls: { rejectUnauthorized: true },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  return cached;
}

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
  replyTo?: string;
  attachments?: Array<{ filename: string; path: string }>;
}

export async function sendMail(mail: OutgoingMail, cfg = smtpFromEnv()) {
  if (process.env.MAIL_SEND_ENABLED !== "true") throw new Error("Sending disabled: MAIL_SEND_ENABLED");
  const transporter = getTransport(cfg);
  const info = await transporter.sendMail({
    from: `"${cfg.fromName}" <${cfg.fromEmail}>`,
    to: mail.to,
    replyTo: mail.replyTo ?? cfg.replyTo,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    headers: mail.headers,
    attachments: mail.attachments,
  });
  return { messageId: info.messageId as string, response: String(info.response ?? "") };
}

/** 纯文本 → 简单 HTML（保留段落和换行，正文一律转义） */
export function textToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const paragraphs = escaped
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.6;color:#111">${paragraphs}</div>`;
}
