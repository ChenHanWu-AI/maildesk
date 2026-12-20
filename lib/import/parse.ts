import * as XLSX from "xlsx";

export type ColumnKey = "email" | "name" | "address" | "company";

export interface PreviewRow {
  row: number;
  email: string;
  name: string;
  address: string;
  company: string;
}

export interface Invalidation {
  row: number;
  reason: string;
}

export interface ValidationResult {
  valid: PreviewRow[];
  duplicates: number[]; // 与库内重复
  repeatedInFile: number[]; // 文件内重复
  suppressed: number[];
  invalid: Invalidation[];
}

const HEADER_HINTS: Record<ColumnKey, string[]> = {
  email: ["邮箱", "电子邮箱", "email", "e-mail", "mail", "邮件地址"],
  name: ["客户名称", "客户名", "姓名", "name", "contact", "联系人", "客户"],
  address: ["客户地址", "地址", "address", "country", "国家", "地区"],
  company: ["公司", "company", "企业", "公司名称"],
};

export function suggestMapping(headers: string[]): Partial<Record<ColumnKey, number>> {
  const mapping: Partial<Record<ColumnKey, number>> = {};
  const taken = new Set<number>();
  for (const key of Object.keys(HEADER_HINTS) as ColumnKey[]) {
    for (let i = 0; i < headers.length; i++) {
      if (taken.has(i)) continue;
      const h = (headers[i] ?? "").trim().toLowerCase();
      if (!h) continue;
      if (HEADER_HINTS[key].some((hint) => h.includes(hint.toLowerCase()))) {
        mapping[key] = i;
        taken.add(i);
        break;
      }
    }
  }
  return mapping;
}

export function readSheet(buffer: ArrayBuffer): { headers: string[]; rows: string[][]; sheetName: string } {
  const wb = XLSX.read(buffer, { type: "array" });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new Error("文件里没有工作表");
  const sheet = wb.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
    // 必须保留空行：否则行号会和 Excel 对不上，用户按行号找不到错在哪
    blankrows: true,
  });
  const [headRow = [], ...body] = matrix;
  return {
    headers: headRow.map((h) => String(h ?? "").trim()),
    rows: body.map((r) => r.map((c) => String(c ?? "").trim())),
    sheetName,
  };
}

export function extractRows(
  rows: string[][],
  mapping: Partial<Record<ColumnKey, number>>,
): PreviewRow[] {
  const out: PreviewRow[] = [];
  rows.forEach((cells, i) => {
    const pick = (k: ColumnKey) => {
      const idx = mapping[k];
      return idx === undefined ? "" : (cells[idx] ?? "").trim();
    };
    const raw = {
      email: pick("email"),
      name: pick("name"),
      address: pick("address"),
      company: pick("company"),
    };
    if (!raw.email && !raw.name && !raw.address && !raw.company) return; // 空行
    out.push({ row: i + 2, ...raw }); // Excel 行号从 2 开始（第 1 行是表头）
  });
  return out;
}

const EMAIL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

export function normalizeEmail(raw: string): { ok: true; email: string } | { ok: false; reason: string } {
  let s = (raw ?? "").trim();
  if (!s) return { ok: false, reason: "邮箱为空" };

  // "John Smith <john@x.com>" → john@x.com
  const angle = s.match(/<([^<>]+)>/);
  if (angle) s = angle[1].trim();

  // 全角转半角
  s = s.replace(/[Ａ-Ｚａ-ｚ０-９＠．＿－]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
  );

  // 一行多个邮箱：只取第一个（兼容全角分隔符）
  const first = s.split(/[;,\s；，、]/)[0] ?? "";
  s = first.trim().toLowerCase();

  if (!s) return { ok: false, reason: "邮箱为空" };
  if (s.includes(" ")) return { ok: false, reason: "邮箱含空格" };
  if (!s.includes("@")) return { ok: false, reason: "缺少 @" };
  const [local, domain] = s.split("@");
  if (!local || !domain) return { ok: false, reason: "邮箱格式不完整" };
  if (local.length > 64) return { ok: false, reason: "邮箱前缀过长" };
  if (local.startsWith(".") || local.endsWith(".") || local.includes(".."))
    return { ok: false, reason: "邮箱前缀有点号问题" };
  // 前缀必须以字母或数字开头/结尾：能挡掉复制粘贴带进来的引号、破折号
  if (!/^[a-z0-9]/.test(local) || !/[a-z0-9]$/.test(local))
    return { ok: false, reason: "邮箱前缀必须以字母或数字开头和结尾" };
  if (!domain.includes(".")) return { ok: false, reason: "域名缺少后缀" };
  if (s.length > 320) return { ok: false, reason: "邮箱过长" };
  if (!EMAIL_RE.test(s)) return { ok: false, reason: "邮箱格式不正确" };

  return { ok: true, email: s };
}

const ROLE_PREFIXES = [
  "info", "sales", "admin", "support", "contact", "office", "service",
  "purchase", "buyer", "marketing", "hello", "team", "hr", "finance",
];

export function isRoleMailbox(email: string): boolean {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  return ROLE_PREFIXES.includes(local.split("+")[0] ?? "");
}

const COUNTRY_HINTS: Array<[RegExp, string]> = [
  [/\b(usa|u\.s\.a|united states|america)\b/i, "USA"],
  [/\b(uk|united kingdom|england|britain)\b/i, "UK"],
  [/\b(germany|deutschland)\b/i, "Germany"],
  [/\b(italy|italia)\b/i, "Italy"],
  [/\b(spain|españa|espana)\b/i, "Spain"],
  [/\b(france)\b/i, "France"],
  [/\b(netherlands|holland)\b/i, "Netherlands"],
  [/\b(sweden|sverige)\b/i, "Sweden"],
  [/\b(norway)\b/i, "Norway"],
  [/\b(denmark)\b/i, "Denmark"],
  [/\b(poland)\b/i, "Poland"],
  [/\b(uae|united arab emirates|dubai)\b/i, "UAE"],
  [/\b(saudi arabia|riyadh|jeddah)\b/i, "Saudi Arabia"],
  [/\b(india|mumbai|delhi|bangalore)\b/i, "India"],
  [/\b(australia|sydney|melbourne)\b/i, "Australia"],
  [/\b(canada|toronto|vancouver)\b/i, "Canada"],
  [/\b(mexico|méxico)\b/i, "Mexico"],
  [/\b(brazil|brasil)\b/i, "Brazil"],
  [/\b(japan|tokyo|osaka)\b/i, "Japan"],
  [/\b(korea|seoul)\b/i, "Korea"],
  [/\b(turkey|türkiye|istanbul)\b/i, "Turkey"],
  [/\b(russia|moscow)\b/i, "Russia"],
  [/\b(south africa)\b/i, "South Africa"],
];

/** 从自由文本地址里猜国家。猜不到返回 null——宁可不填，也不要瞎填。 */
export function guessCountry(address: string): string | null {
  for (const [re, name] of COUNTRY_HINTS) {
    if (re.test(address)) return name;
  }
  return null;
}

export function validateRows(
  rows: PreviewRow[],
  opts: { existing?: Set<string>; suppressed?: Set<string> } = {},
): ValidationResult {
  const existing = opts.existing ?? new Set<string>();
  const suppressed = opts.suppressed ?? new Set<string>();
  const seen = new Set<string>();
  const res: ValidationResult = { valid: [], duplicates: [], repeatedInFile: [], suppressed: [], invalid: [] };

  for (const row of rows) {
    const norm = normalizeEmail(row.email);
    if (!norm.ok) {
      res.invalid.push({ row: row.row, reason: norm.reason });
      continue;
    }
    const email = norm.email;

    if (suppressed.has(email)) {
      res.suppressed.push(row.row);
      continue;
    }
    if (existing.has(email)) {
      res.duplicates.push(row.row);
      continue;
    }
    if (seen.has(email)) {
      res.repeatedInFile.push(row.row);
      continue;
    }
    seen.add(email);

    res.valid.push({
      row: row.row,
      email,
      name: row.name.trim() || email.split("@")[0]!,
      address: row.address.trim(),
      company: row.company.trim(),
    });
  }

  return res;
}
