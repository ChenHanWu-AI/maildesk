/**
 * 状态机（v0.4 定稿）
 *
 * 两层状态：
 *   Thread  — 2 等客户 / 3 AI 处理中 / 4 待人工（真正流转的载体）
 *   Customer — 1 未发送 / 2 等客户 / 3 AI 处理中 / 4 待人工 / 5 成交 / 6 关闭（派生）
 *
 * 规则：
 *   1. 会话状态只由事件驱动，非法迁移直接抛错，不做"猜一个合理值"。
 *   2. 客户状态永远由 deriveCustomerStage() 算出来，禁止手写。
 *   3. 5/6 是结果态，不参与派生；重新激活走 reopen。
 */

export const STAGE = {
  BLANK: 1,
  WAITING: 2,
  PROCESSING: 3,
  HUMAN: 4,
  WON: 5,
  CLOSED: 6,
} as const;

export type CustomerStage = 1 | 2 | 3 | 4 | 5 | 6;
export type ThreadStage = 2 | 3 | 4;
export type ThreadEvent = "inbound" | "ai_hit" | "ai_miss" | "ai_timeout" | "human_reply" | "ai_draft";
export type WaitingOn = "customer" | "us" | "none";
export type Handler = "ai" | "human";

/** stage 的兼容映射；transit 会按事件覆盖（例如 human_reply 后是等客户） */
export function dimensionsFor(
  stage: ThreadStage,
  aiEnabled: boolean,
): { waitingOn: WaitingOn; handler: Handler } {
  if (stage === 2) return { waitingOn: "customer", handler: aiEnabled ? "ai" : "human" };
  if (stage === 3) return { waitingOn: "us", handler: "ai" };
  return { waitingOn: "us", handler: "human" };
}

/**
 * 会话状态迁移表：from → event → to
 *
 * 产品规则：
 *   - 会话在「AI 托管」(2) 时收到来信 → AI 先试答 (3)
 *   - AI 答不了 → 待人工 (4)
 *   - 一旦进了「待人工」，人来信/人回复都留在待人工，绝不自动跳回托管
 */
export const THREAD_TRANSITIONS: Record<ThreadStage, Partial<Record<ThreadEvent, ThreadStage>>> = {
  // 托管中：客户来信 → AI 处理；人主动回复 → 转人工
  2: { inbound: 3, human_reply: 4 },
  // AI 正在处理：客户又来信仍归并处理；人插手 → 待人工
  3: { inbound: 3, ai_hit: 2, ai_miss: 4, ai_timeout: 4, human_reply: 4, ai_draft: 4 },
  // 待人工：客户再来信、人回完，都还是待人工（要不要交 AI 由人点）
  4: { inbound: 4, human_reply: 4 },
};

export class InvalidTransitionError extends Error {
  readonly from: ThreadStage;
  readonly event: ThreadEvent;

  constructor(from: ThreadStage, event: ThreadEvent) {
    super(`非法会话迁移：stage=${from} 不接受事件 "${event}"`);
    this.name = "InvalidTransitionError";
    this.from = from;
    this.event = event;
  }
}

export function nextThreadStage(from: ThreadStage, event: ThreadEvent): ThreadStage {
  const to = THREAD_TRANSITIONS[from]?.[event];
  if (to === undefined) throw new InvalidTransitionError(from, event);
  return to;
}

export function canTransition(from: ThreadStage, event: ThreadEvent): boolean {
  return THREAD_TRANSITIONS[from]?.[event] !== undefined;
}

/**
 * 客户状态派生。
 * - 没有未关闭会话：成交/关闭保持结果态，其余归为空白
 * - 有未关闭会话：一律按会话聚合（成交客户又来信时，会被重新拉回工作流）
 * 优先级：待人工 > AI 处理中 > 等客户
 */
export function deriveCustomerStage(
  current: CustomerStage,
  threadStages: ThreadStage[],
): CustomerStage {
  if (threadStages.length === 0) {
    return current === STAGE.WON || current === STAGE.CLOSED ? current : STAGE.BLANK;
  }
  if (threadStages.includes(STAGE.HUMAN)) return STAGE.HUMAN;
  if (threadStages.includes(STAGE.PROCESSING)) return STAGE.PROCESSING;
  if (threadStages.includes(STAGE.WAITING)) return STAGE.WAITING;
  // 只可能是已关闭的会话漏网：保守起见归为空白
  return STAGE.BLANK;
}

/** 群发只允许发给"空白"客户；其他状态一律跳过，避免正在谈的客户收到开发信 */
export function canEnqueueForCampaign(stage: CustomerStage): boolean {
  return stage === STAGE.BLANK;
}

export const STAGE_LABEL: Record<CustomerStage, string> = {
  1: "未发送",
  // 2 和 3 对用户是同一个状态：AI 在跟这条会话
  2: "AI 托管",
  3: "AI 托管",
  4: "待人工",
  5: "成交",
  6: "关闭",
};

export const THREAD_STAGE_LABEL: Record<ThreadStage, string> = {
  2: "AI 托管",
  3: "AI 托管",
  4: "待人工",
};

/** 看板列顺序：3 也显示，否则卡在 3 的客户在界面上不存在 */
export const BOARD_COLUMNS: CustomerStage[] = [
  STAGE.BLANK,
  STAGE.WAITING,
  STAGE.PROCESSING,
  STAGE.HUMAN,
  STAGE.WON,
  STAGE.CLOSED,
];
