/**
 * AI 判定：只允许依据知识文档回答。
 *
 * 关键不是 prompt 写得狠，而是服务端有硬校验：
 *   - 模型必须原样引用文档里的一句话（quote）
 *   - 服务端确认这句确实出现在文档里，否则一律降级为"文档里没有"
 * 这样即使模型"自己知道"答案，也会被拦成转人工。
 */

import { getAiSettings } from "../app-config.ts";

export interface Decision {
  hit: boolean;
  answer?: string;
  quote?: string;
  reason?: string;
  raw?: string;
}

const SYSTEM = `你是外贸公司的邮件助理。你只能依据【知识文档】回答客户问题。

规则：
1. 只有当文档里明确写出答案时，hit 才为 true，并且必须在 quote 字段里**原样抄写**文档中的那一句依据（逐字复制，不要改写）。
2. 文档中的**任何一句**都可以作为依据——不要判断它"像不像正式产品说明"，也不要因为它是测试条目、口语化、看起来奇怪而拒绝。只要问题能被文档中的某一句直接回答，就必须 hit=true。
3. 如果文档没有明确写出答案，或者只是相关但不完全一致：hit=false，answer 留空。不要推测，不要使用你自己的知识，即使你知道答案。
4. answer 用英文，60~120 词，语气专业，不编造价格/交期/认证。
5. 只输出 JSON，不要 markdown 代码块。

输出格式：
{"hit": true|false, "answer": "...", "quote": "...", "reason": "用一句话说明依据或为什么没有"}`;

function normalize(s: string): string {
  return s.replace(/\s+/g, "").replace(/[，。；：、""''（）()\-—]/g, "").toLowerCase();
}

/** quote 必须真的出现在文档里，否则视为没命中（防模型编依据） */
export function grounded(doc: string, quote: string | undefined): boolean {
  if (!quote || quote.trim().length < 2) return false;
  return normalize(doc).includes(normalize(quote));
}

export async function decide(params: {
  doc: string;
  subject: string;
  question: string;
}): Promise<Decision> {
  const ai = getAiSettings();
  const key = ai.apiKey;
  if (!key) throw new Error("AI 未配置：请在设置页填写 API Key");

  const base = ai.baseUrl;
  const model = ai.model;
  const timeoutMs = Number(process.env.AI_TIMEOUT_MS ?? 30000);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 600,
        messages: [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: `【知识文档】\n${params.doc}\n\n【客户邮件】\n主题：${params.subject}\n正文：${params.question}`,
          },
        ],
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`DeepSeek ${res.status}: ${text.slice(0, 200)}`);
    }

    const json = await res.json();
    const content: string = json.choices?.[0]?.message?.content ?? "";
    const cleaned = content.replace(/^```json\s*/i, "").replace(/```$/, "").trim();

    let parsed: Decision;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return { hit: false, reason: "模型返回不是合法 JSON", raw: content.slice(0, 300) };
    }

    if (!parsed.hit) {
      return { hit: false, reason: parsed.reason ?? "文档里没有", raw: content.slice(0, 300) };
    }

    if (!parsed.answer?.trim()) {
      return { hit: false, reason: "hit=true 但 answer 为空" };
    }

    // 硬校验：引用的那句话必须真的在文档里
    if (!grounded(params.doc, parsed.quote)) {
      return {
        hit: false,
        reason: `引用的依据不在文档里：${(parsed.quote ?? "").slice(0, 60)}`,
        raw: content.slice(0, 300),
      };
    }

    return parsed;
  } finally {
    clearTimeout(timer);
  }
}
