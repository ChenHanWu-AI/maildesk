import test from "node:test";
import assert from "node:assert/strict";

import { dimensionsFor } from "../lib/stage.ts";
import {
  STAGE,
  nextThreadStage,
  canTransition,
  deriveCustomerStage,
  canEnqueueForCampaign,
  InvalidTransitionError,
  type ThreadStage,
  type ThreadEvent,
} from "../lib/stage.ts";

test("会话迁移：2 收到来信 → 3", () => {
  assert.equal(nextThreadStage(2, "inbound"), 3);
});

test("会话迁移：3 时客户又来信 → 仍是 3（合并，不重复入队）", () => {
  assert.equal(nextThreadStage(3, "inbound"), 3);
});

test("会话迁移：3 时 AI 命中 → 2", () => {
  assert.equal(nextThreadStage(3, "ai_hit"), 2);
});

test("会话迁移：3 时未命中 / 超时 → 4", () => {
  assert.equal(nextThreadStage(3, "ai_miss"), 4);
  assert.equal(nextThreadStage(3, "ai_timeout"), 4);
});

test("会话迁移：4 时客户再来信 → 仍是 4（只追加未读）", () => {
  assert.equal(nextThreadStage(4, "inbound"), 4);
});

test("会话迁移：待人工时人回复 → 仍留在待人工（不自动跳回托管）", () => {
  assert.equal(nextThreadStage(4, "human_reply"), 4);
});

test("会话迁移：托管中客户来信 → AI 处理", () => {
  assert.equal(nextThreadStage(2, "inbound"), 3);
});

test("非法迁移必须抛错，不能悄悄放过", () => {
  const illegal: Array<[ThreadStage, ThreadEvent]> = [
    [2, "ai_hit"],
    [4, "ai_hit"],
    [4, "ai_timeout"],
  ];
  for (const [from, event] of illegal) {
    assert.equal(canTransition(from, event), false, `${from}/${event} 应该非法`);
    assert.throws(() => nextThreadStage(from, event), InvalidTransitionError);
  }
});

test("客户状态派生：空会话 → 空白", () => {
  assert.equal(deriveCustomerStage(1, []), STAGE.BLANK);
});

test("客户状态派生：一个 2 → 等回复", () => {
  assert.equal(deriveCustomerStage(1, [2]), STAGE.WAITING);
});

test("客户状态派生：优先级 4 > 3 > 2", () => {
  assert.equal(deriveCustomerStage(1, [2, 3]), STAGE.PROCESSING);
  assert.equal(deriveCustomerStage(1, [2, 3, 4]), STAGE.HUMAN);
  assert.equal(deriveCustomerStage(1, [2, 2]), STAGE.WAITING);
});

test("客户状态派生：没有未结会话时保持结果态", () => {
  assert.equal(deriveCustomerStage(STAGE.WON, []), STAGE.WON);
  assert.equal(deriveCustomerStage(STAGE.CLOSED, []), STAGE.CLOSED);
});

test("客户状态派生：成交/关闭客户又来信（新会话）会被拉回工作流", () => {
  assert.equal(deriveCustomerStage(STAGE.WON, [4]), STAGE.HUMAN);
  assert.equal(deriveCustomerStage(STAGE.CLOSED, [3]), STAGE.PROCESSING);
  assert.equal(deriveCustomerStage(STAGE.WON, [2]), STAGE.WAITING);
});

test("群发只允许空白客户", () => {
  assert.equal(canEnqueueForCampaign(STAGE.BLANK), true);
  for (const s of [2, 3, 4, 5, 6] as const) {
    assert.equal(canEnqueueForCampaign(s), false, `stage=${s} 不该入队`);
  }
});

test("迁移表必须精确匹配白名单（删掉任何一条都会红）", () => {
  const allowed: Record<number, ThreadEvent[]> = {
    2: ["inbound", "human_reply"],
    3: ["inbound", "ai_hit", "ai_miss", "ai_timeout", "human_reply"],
    4: ["inbound", "human_reply"],
  };
  const events: ThreadEvent[] = ["inbound", "ai_hit", "ai_miss", "ai_timeout", "human_reply"];
  for (const from of [2, 3, 4] as ThreadStage[]) {
    for (const e of events) {
      assert.equal(
        canTransition(from, e),
        allowed[from]!.includes(e),
        `stage=${from} event=${e} 的允许性不符合预期`,
      );
    }
  }
});

test("状态维度映射：2/3/4 的 waitingOn × handler", () => {
  assert.deepEqual(dimensionsFor(2, true), { waitingOn: "customer", handler: "ai" });
  assert.deepEqual(dimensionsFor(2, false), { waitingOn: "customer", handler: "human" });
  assert.deepEqual(dimensionsFor(3, true), { waitingOn: "us", handler: "ai" });
  assert.deepEqual(dimensionsFor(4, true), { waitingOn: "us", handler: "human" });
});
