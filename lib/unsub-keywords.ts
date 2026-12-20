/**
 * 判断客户是不是在说"退订"。
 *
 * 目标：既不能漏（漏了会继续发 → 投诉 → 域名信誉），也不能误杀
 * （"退订政策是什么""我不想退订"是正常咨询）。
 * 允许一句话里既有退订又有业务问题，例如"我要退订，另外 MOQ 多少"。
 */

const OPT_OUT =
  /(我要退订|要退订|退订|取消订阅|不再接收|不要再发|不要发了|别再发了|停止发送|unsubscribe|remove\s+me|opt[\s-]?out|stop\s+emailing|take\s+me\s+off)/i;

/** 在问"退订政策/怎么退订"，不是要退订 */
const ASKING_ABOUT =
  /(退订政策|退订规则|退订流程|退订方式|退订链接|退订按钮|怎么退订|如何退订|怎样退订|能退订吗|可以退订吗)/i;

/** 否定句：我不想退订 / 不用退订 */
const NEGATED = /(不想|不用|不需要|别|不用给我)退订/;

export function looksLikeUnsubscribe(text: string, extraKeywords: string[] = []): boolean {
  const raw = (text ?? "").trim();
  if (!raw) return false;
  // 太长的一律不判：真正的退订诉求不会写成长文
  if (raw.length > 160) return false;
  if (ASKING_ABOUT.test(raw)) return false;
  if (NEGATED.test(raw)) return false;
  if (OPT_OUT.test(raw)) return true;

  // 后台配置的额外关键词
  const lower = raw.toLowerCase();
  return extraKeywords.some((k) => {
    const key = k.trim().toLowerCase();
    if (!key) return false;

    // 纯英文单词（如 stop）：只认"整句就是这个意思"，避免 "stop by our booth" 误杀
    if (/^[a-z0-9-]+$/.test(key)) {
      const normalized = lower
        .replace(/[^a-z0-9 ]/g, " ")
        .replace(/\b(please|now|thanks|thank you)\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      return normalized === key;
    }

    // 英文短语（remove us / opt out）：按单词边界包含
    if (/^[a-z0-9][a-z0-9 .'-]*$/i.test(key)) {
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(lower);
    }

    // 中文等：包含即可
    return lower.includes(key);
  });
}
