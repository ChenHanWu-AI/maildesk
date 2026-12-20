export interface TemplateVars {
  name: string;
  first_name: string;
  email: string;
  company: string;
  country: string;
  signature: string;
}

const VAR_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;

/** 只替换已知变量，未知的保留原样（避免静默吞掉拼写错误） */
export function renderTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(VAR_RE, (raw, key: string) => (key in vars ? vars[key]! : raw));
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"');
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 群发邮件末尾固定加这句：客户回复它就不再发（中英双语，海外客户也看得懂） */
export const UNSUBSCRIBE_HINT =
  '如需退订请回复：我要退订（To unsubscribe, reply "unsubscribe"）';
