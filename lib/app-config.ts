import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * 本地配置存储：
 * - 有 DATA_DIR：<DATA_DIR>/config.enc.json + config.key
 * - 没有：项目目录下 config.local.enc.json + config.local.key（开发用）
 *
 * 说明：这是"静态加密"，密钥和密文放在一起。它防的是误传/误看文件，
 * 不防能读整个数据目录的人。跨机迁移时整个 DATA_DIR 一起走，配置就能用。
 * 真正绑定机器的 DPAPI 放到打包阶段再做。
 */
export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
}

export interface ImapSettings {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export interface AiSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AppConfig {
  smtp?: SmtpSettings;
  imap?: ImapSettings;
  ai?: AiSettings;
  signature?: string;
}

const baseDir = process.env.DATA_DIR?.trim() || process.cwd();
const configPath = path.join(baseDir, process.env.DATA_DIR ? "config.enc.json" : "config.local.enc.json");
const keyPath = path.join(baseDir, process.env.DATA_DIR ? "config.key" : "config.local.key");

let cached: { mtimeMs: number; cfg: AppConfig } | null = null;

function readKey(create: boolean): Buffer | null {
  if (existsSync(keyPath)) {
    const raw = readFileSync(keyPath, "utf8").trim();
    const buf = Buffer.from(raw, "base64");
    if (buf.length === 32) return buf;
  }
  if (!create) return null;
  mkdirSync(path.dirname(keyPath), { recursive: true });
  const key = randomBytes(32);
  writeFileSync(keyPath, key.toString("base64"), { encoding: "utf8", mode: 0o600 });
  return key;
}

export function loadAppConfig(): AppConfig {
  try {
    if (!existsSync(configPath)) {
      cached = null;
      return {};
    }
    const mtimeMs = statSync(configPath).mtimeMs;
    if (cached && cached.mtimeMs === mtimeMs) return cached.cfg;

    const key = readKey(false);
    if (!key) return {};
    const box = JSON.parse(readFileSync(configPath, "utf8")) as {
      iv: string;
      tag: string;
      data: string;
    };
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"));
    decipher.setAuthTag(Buffer.from(box.tag, "base64"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(box.data, "base64")),
      decipher.final(),
    ]).toString("utf8");
    const cfg = JSON.parse(plain) as AppConfig;
    cached = { mtimeMs, cfg };
    return cfg;
  } catch (e) {
    console.warn("读取配置失败，回退到 .env：", e instanceof Error ? e.message : String(e));
    return {};
  }
}

export function saveAppConfig(patch: Partial<AppConfig>): AppConfig {
  const current = loadAppConfig();
  const next: AppConfig = {
    smtp: patch.smtp ? { ...current.smtp, ...patch.smtp } : current.smtp,
    imap: patch.imap ? { ...current.imap, ...patch.imap } : current.imap,
    ai: patch.ai ? { ...current.ai, ...patch.ai } : current.ai,
    signature: patch.signature !== undefined ? patch.signature : current.signature,
  };

  const key = readKey(true)!;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([
    cipher.update(JSON.stringify(next), "utf8"),
    cipher.final(),
  ]);
  const box = {
    v: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
  mkdirSync(path.dirname(configPath), { recursive: true });
  const tmp = `${configPath}.tmp`;
  writeFileSync(tmp, JSON.stringify(box), "utf8");
  renameSync(tmp, configPath);
  cached = null;
  return next;
}

/** 配置优先，缺的字段回退 .env；返回 null 表示完全没配 */
export function getSmtpSettings(): SmtpSettings | null {
  const c = loadAppConfig().smtp;
  const host = c?.host || process.env.SMTP_HOST || "";
  const fromEmail = c?.fromEmail || process.env.SMTP_FROM_EMAIL || "";
  if (!host || !fromEmail) return null;
  return {
    host,
    port: Number(c?.port ?? process.env.SMTP_PORT ?? 587),
    secure: c?.secure ?? process.env.SMTP_SECURE === "true",
    user: c?.user || process.env.SMTP_USER || "",
    pass: c?.pass || process.env.SMTP_PASS || "",
    fromEmail,
    fromName: c?.fromName || process.env.SMTP_FROM_NAME || "MailDesk",
  };
}

export function getImapSettings(): ImapSettings | null {
  const c = loadAppConfig().imap;
  const host = c?.host || process.env.IMAP_HOST || "";
  const user = c?.user || process.env.IMAP_USER || "";
  const pass = c?.pass || process.env.IMAP_PASS || "";
  if (!host || !user) return null;
  return {
    host,
    port: Number(c?.port ?? process.env.IMAP_PORT ?? 993),
    secure: c?.secure ?? process.env.IMAP_SECURE !== "false",
    user,
    pass,
  };
}

export function getAiSettings(): AiSettings {
  const c = loadAppConfig().ai;
  return {
    baseUrl: (c?.baseUrl || process.env.AI_BASE_URL || "https://api.deepseek.com/v1").replace(/\/$/, ""),
    apiKey: c?.apiKey || process.env.AI_API_KEY || "",
    model: c?.model || process.env.AI_MODEL || "deepseek-chat",
  };
}

export function getSignature(): string {
  return loadAppConfig().signature ?? process.env.SMTP_SIGNATURE ?? "";
}

/** 给设置页用：不返回密码原文 */
export function maskedConfig() {
  const c = loadAppConfig();
  return {
    smtp: {
      host: c.smtp?.host ?? process.env.SMTP_HOST ?? "",
      port: c.smtp?.port ?? Number(process.env.SMTP_PORT ?? 465),
      secure: c.smtp?.secure ?? process.env.SMTP_SECURE === "true",
      user: c.smtp?.user ?? process.env.SMTP_USER ?? "",
      fromEmail: c.smtp?.fromEmail ?? process.env.SMTP_FROM_EMAIL ?? "",
      fromName: c.smtp?.fromName ?? process.env.SMTP_FROM_NAME ?? "MailDesk",
      hasPass: Boolean(c.smtp?.pass || process.env.SMTP_PASS),
    },
    imap: {
      host: c.imap?.host ?? process.env.IMAP_HOST ?? "",
      port: c.imap?.port ?? Number(process.env.IMAP_PORT ?? 993),
      secure: c.imap?.secure ?? process.env.IMAP_SECURE !== "false",
      user: c.imap?.user ?? process.env.IMAP_USER ?? "",
      hasPass: Boolean(c.imap?.pass || process.env.IMAP_PASS),
    },
    ai: {
      baseUrl: c.ai?.baseUrl ?? process.env.AI_BASE_URL ?? "https://api.deepseek.com/v1",
      model: c.ai?.model ?? process.env.AI_MODEL ?? "deepseek-chat",
      hasKey: Boolean(c.ai?.apiKey || process.env.AI_API_KEY),
    },
    signature: c.signature ?? process.env.SMTP_SIGNATURE ?? "",
    storage: process.env.DATA_DIR ? "DATA_DIR" : "项目目录",
  };
}
