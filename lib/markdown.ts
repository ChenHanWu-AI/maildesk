/**
 * 够用的 Markdown：标题、粗体、斜体、链接、图片、无序/有序列表、引用、分隔线、表格。
 * 不引外部依赖；先转义 HTML，再套标签，避免注入。
 */

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inline(escaped: string): string {
  let s = escaped;

  // 图片 ![alt](url 或 cid:xxx)
  s = s.replace(
    /!\[([^\]]*)\]\(([^)\s]+)\)/g,
    (_m, alt: string, src: string) =>
      `<img src="${src}" alt="${alt}" style="max-width:100%;height:auto;display:block;margin:8px 0">`,
  );

  // 链接 [文字](url)
  s = s.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    '<a href="$2" style="color:#1d4ed8">$1</a>',
  );

  // 粗体 **x**
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // 斜体 *x*
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return s;
}

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function cells(line: string): string[] {
  return line
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function markdownToHtml(md: string): string {
  const lines = (md ?? "").replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: "ul" | "ol" | null = null;

  const flushPara = () => {
    if (para.length) {
      out.push(`<p style="margin:0 0 12px">${inline(para.join("<br>"))}</p>`);
      para = [];
    }
  };
  const closeList = () => {
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, "");

    // 表格：当前行有 |，下一行是分隔线
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      flushPara();
      closeList();
      const head = cells(line);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].includes("|") && lines[j].trim()) {
        rows.push(cells(lines[j]));
        j += 1;
      }
      const th = head
        .map(
          (c) =>
            `<th style="border:1px solid #e5e7eb;padding:6px 8px;background:#f8fafc;text-align:left">${inline(
              esc(c),
            )}</th>`,
        )
        .join("");
      const tr = rows
        .map(
          (r) =>
            `<tr>${r
              .map(
                (c) =>
                  `<td style="border:1px solid #e5e7eb;padding:6px 8px;vertical-align:top">${inline(esc(c))}</td>`,
              )
              .join("")}</tr>`,
        )
        .join("");
      out.push(
        `<table style="border-collapse:collapse;margin:0 0 12px;font-size:13.5px"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`,
      );
      i = j - 1;
      continue;
    }

    if (!line.trim()) {
      flushPara();
      closeList();
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      flushPara();
      closeList();
      const level = heading[1].length;
      const size = level === 1 ? 20 : level === 2 ? 17 : 15;
      out.push(
        `<h${level} style="font-size:${size}px;margin:16px 0 8px">${inline(esc(heading[2]))}</h${level}>`,
      );
      continue;
    }

    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    if (ul) {
      flushPara();
      if (list !== "ul") {
        closeList();
        out.push('<ul style="margin:0 0 12px;padding-left:20px">');
        list = "ul";
      }
      out.push(`<li>${inline(esc(ul[1]))}</li>`);
      continue;
    }

    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    if (ol) {
      flushPara();
      if (list !== "ol") {
        closeList();
        out.push('<ol style="margin:0 0 12px;padding-left:20px">');
        list = "ol";
      }
      out.push(`<li>${inline(esc(ol[1]))}</li>`);
      continue;
    }

    if (/^>\s?/.test(line)) {
      flushPara();
      closeList();
      out.push(
        `<blockquote style="margin:0 0 12px;padding-left:10px;border-left:3px solid #e5e7eb;color:#6b7280">${inline(
          esc(line.replace(/^>\s?/, "")),
        )}</blockquote>`,
      );
      continue;
    }

    if (/^-{3,}$/.test(line.trim())) {
      flushPara();
      closeList();
      out.push('<hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0">');
      continue;
    }

    para.push(esc(line));
  }

  flushPara();
  closeList();
  return `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.65;color:#111">${out.join("")}</div>`;
}

/** 纯文本备选：去掉 Markdown 标记，链接保留 URL，图片留说明，表格按行展开 */
export function markdownToText(md: string): string {
  return (md ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_m, alt: string) => (alt ? `[图片: ${alt}]` : "[图片]"))
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2")
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "· ")
    .replace(/^>\s?/gm, "")
    .replace(/^\|?[\s:|-]+\|[\s:|-]*$/gm, "")
    .replace(/^\s*\|/gm, "")
    .replace(/\|\s*$/gm, "")
    .replace(/\s*\|\s*/g, " | ")
    .replace(/^-{3,}$/gm, "");
}

/** 粗略判断是不是"用了 Markdown"（用于预览提示） */
export function looksLikeMarkdown(md: string): boolean {
  return /(^#{1,3}\s|\*\*[^*]+\*\*|!?\[[^\]]+\]\(https?:\/\/|!\[[^\]]*\]\(cid:|^\s*[-*]\s|^\s*\d+\.\s|^\s*\|.*\|)/m.test(
    md ?? "",
  );
}

/** 预览时把 cid: 换成应用内可访问的图片地址 */
export function cidToPreview(html: string): string {
  return html.replace(/src="cid:img-(\d+)@maildesk"/g, 'src="/api/attachments/$1"');
}


/** 富文本正文入库前清洗：去脚本、iframe、样式、事件属性、危险协议 */
export function sanitizeEmailHtml(html: string): string {
  return (html ?? "")
    .replace(/<(style|script|iframe|object|embed|link|meta|form|svg|math)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|iframe|object|embed|link|meta|input|button)[^>]*\/?>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*"\s*(javascript|vbscript|data:text\/html)[^"]*"/gi, '$1="#"')
    .replace(/(href|src)\s*=\s*'\s*(javascript|vbscript|data:text\/html)[^']*'/gi, "$1='#'")
    .replace(/javascript:/gi, "");
}
/** HTML → 纯文本：表格用 | 分隔、保留链接 URL、图片留说明、去掉样式脚本 */
export function htmlToText(html: string): string {
  return (html ?? "")
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<\/(tr)>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, (_m, alt: string) => (alt ? `[图片: ${alt}]` : "[图片]"))
    .replace(/<img[^>]*>/gi, "[图片]")
    .replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, text: string) => `${text} (${href})`)
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
