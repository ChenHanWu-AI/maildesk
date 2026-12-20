import type { ParsedMail } from "mailparser";

export function detectBounce(raw: string, parsed: ParsedMail) {
  if (!/multipart\/report/i.test(raw) &&
      !/退信|undeliver|mail delivery failed|delivery status notification|returned mail/i.test(parsed.subject ?? "")) return;
  const body = [parsed.text, parsed.html || ""].join(" ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ").replace(/\s+/g, " ").trim();
  const finals = [...raw.matchAll(/^Final-Recipient:\s*rfc822;\s*<?([^\s;>]+)/gim)];
  if (finals.length > 1) return; // Do not apply a single status to a multi-recipient report.
  const email = (finals[0]?.[1] ?? body.match(/(?:无法发送到|Your message to)\s*([^\s，,。<>]+@[^\s，,。<>]+)/i)?.[1])?.toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
  const action = raw.match(/^Action:\s*(\w+)/im)?.[1]?.toLowerCase();
  if (action && action !== "failed") return;
  const diag = body.split(/退信原因/).at(-1)!.split(/解决方案|Reporting-MTA:|Original Message|原始邮件/i)[0];
  const smtp = diag.match(/(?:said:|smtp;|responded:)\s*([45]\d\d)(?:[ -]+([45]\.\d+\.\d+))?/i);
  const status = raw.match(/^Status:\s*([245]\.\d+\.\d+)/im)?.[1] ?? smtp?.[2] ?? smtp?.[1];
  if (status?.startsWith("2")) return;
  const policy = /^(5\.7\.|5\.4\.1$)/.test(status ?? "") || /access denied|allowed senders|unauthenticated|spf\b|dkim\b|dmarc\b|blocked|blacklist|spam|reputation|拒收|拒绝接收|认证失败/i.test(diag);
  const temporary = status?.startsWith("4") || /邮箱已满|mailbox full|try again|临时|稍后|delayed|超时/i.test(diag);
  const invalid = /收件人.{0,90}不存在|用户不存在|地址不存在|无效的?地址|user unknown|no such user|unknown recipient|invalid recipient|recipient not found/i.test(diag);
  const permanent = !policy && !temporary && (status === "5.1.1" ||
    (invalid && (!status || /^(?:5\d\d|5\.0\.0|5\.1\.\d+)$/.test(status))));
  const reason = permanent ? "收件地址无效" : /allowed senders|5\.7\.133/i.test(diag+" "+status) ? "群组仅允许内部或授权发件人" :
    policy ? "收件方策略拒收" : /发送尝试已经持续|timed out/i.test(body) ? "投递超时，服务器已停止重试" :
    temporary ? "临时投递失败" : "投递失败，需人工核查";
  const originalId = raw.match(/^Original-Message-ID:\s*(<[^>\s]+>)/im)?.[1];
  return { email, status, permanent, reason, originalId };
}
