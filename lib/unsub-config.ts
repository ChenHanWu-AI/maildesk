import { prisma } from "./db.ts";

export interface UnsubConfig {
  /** 关闭后：收到退订回复不再自动拉黑，只当普通来信 */
  enabled: boolean;
  /** 每封群发末尾追加的提示；留空则不加 */
  hint: string;
  /** 额外关键词，逗号分隔；内置的「退订/unsubscribe」始终有效 */
  keywords: string[];
}

export const DEFAULT_UNSUB: UnsubConfig = {
  enabled: true,
  hint: '如需退订请回复：我要退订（To unsubscribe, reply "unsubscribe"）',
  keywords: [],
};

const KEY = "unsubscribe:config";

/**
 * 每次直接读库：配置改动必须立刻生效，不能因为缓存让"改完还是旧提示"。
 * 单次查询走主键索引，对单人系统可以忽略不计。
 */
export async function getUnsubConfig(): Promise<UnsubConfig> {
  let row = null;
  try {
    row = await prisma.setting.findUnique({ where: { key: KEY } });
  } catch {
    // 读配置失败不能让收信/发信崩：退回默认值
    return DEFAULT_UNSUB;
  }

  const raw = (row?.value ?? {}) as Partial<UnsubConfig>;
  return {
    enabled: raw.enabled !== false,
    hint: typeof raw.hint === "string" ? raw.hint : DEFAULT_UNSUB.hint,
    keywords: Array.isArray(raw.keywords)
      ? raw.keywords.filter((k): k is string => typeof k === "string" && k.trim().length > 0)
      : [],
  };
}

export async function saveUnsubConfig(cfg: UnsubConfig): Promise<UnsubConfig> {
  const clean: UnsubConfig = {
    enabled: Boolean(cfg.enabled),
    hint: (cfg.hint ?? "").trim().slice(0, 500),
    keywords: (cfg.keywords ?? [])
      .map((k) => k.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 50),
  };
  await prisma.setting.upsert({
    where: { key: KEY },
    update: { value: clean as never },
    create: { key: KEY, value: clean as never },
  });
  return clean;
}
