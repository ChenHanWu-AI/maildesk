import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 邮件头 List-Unsubscribe 用的 token。
 * 客户点"退订"会发一封主题为 `unsubscribe <token>` 的邮件到发件箱，
 * worker 收信时校验 token，命中就直接拉黑，不依赖正文关键词。
 */
function secret(): string {
  return process.env.UNSUBSCRIBE_SECRET ?? "";
}

export function unsubToken(customerId: number): string {
  const s = secret();
  if (!s) return "";
  return createHmac("sha256", s).update(`unsubscribe:${customerId}`).digest("hex").slice(0, 32);
}

export function verifyUnsubToken(customerId: number, token: string): boolean {
  const expected = unsubToken(customerId);
  if (!expected || !token) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(token.toLowerCase(), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 生成 mailto 链接；没有密钥或发件地址时返回 null（就不发这个头） */
export function unsubscribeMailto(customerId: number, fromEmail: string): string | null {
  const token = unsubToken(customerId);
  if (!token || !fromEmail) return null;
  return `mailto:${fromEmail}?subject=unsubscribe%20${token}`;
}

/** 匹配主题里的 token，容忍客户端加 Re:/Fwd: 前缀 */
export function parseUnsubSubject(subject: string): string | null {
  const m = /^\s*(?:(?:re|fwd|fw)\s*:\s*)*unsubscribe\s+([a-f0-9]{16,64})\s*$/i.exec(subject ?? "");
  return m ? m[1].toLowerCase() : null;
}
