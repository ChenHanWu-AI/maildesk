import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeUnsubscribe } from "../lib/unsub-keywords.ts";
import {
  parseUnsubSubject,
  unsubscribeMailto,
  unsubToken,
  verifyUnsubToken,
} from "../lib/unsub-token.ts";

test("整句退订算", () => {
  for (const t of ["退订", "退订！", "请帮我退订", "我要退订", "取消订阅", "unsubscribe", "Unsubscribe."]) {
    assert.equal(looksLikeUnsubscribe(t), true, `"${t}" 应识别为退订`);
  }
});

test("退订同时问业务，也算退订（不能漏）", () => {
  assert.equal(looksLikeUnsubscribe("我要退订，另外 MOQ 多少？"), true);
  assert.equal(looksLikeUnsubscribe("Please remove me from your mailing list."), true);
  assert.equal(looksLikeUnsubscribe("stop emailing me please"), true);
});

test("咨询类不算（防误杀）", () => {
  for (const t of [
    "退订政策是什么？",
    "我不想退订",
    "请问怎么退订？",
    "退订链接点不开",
    "你们为什么给我发邮件，我要投诉",
  ]) {
    assert.equal(looksLikeUnsubscribe(t), false, `"${t}" 不应识别为退订`);
  }
});

test("长正文里带退订二字不算", () => {
  const long =
    "你好，我们看了目录，MOQ 和交期都可以，但是想先确认一下你们的退订方式，另外价格能不能再谈谈，我们这边量很大的。";
  assert.equal(looksLikeUnsubscribe(long), false);
});

test("空消息不算", () => {
  assert.equal(looksLikeUnsubscribe(""), false);
  assert.equal(looksLikeUnsubscribe("   "), false);
});

test("后台配置的额外关键词生效（中文按包含）", () => {
  assert.equal(looksLikeUnsubscribe("以后别发了", ["别发了"]), true);
  assert.equal(looksLikeUnsubscribe("请把我移出名单", ["移出名单"]), true);
});

test("英文关键词按单词边界，不误伤", () => {
  assert.equal(looksLikeUnsubscribe("please stop", ["stop"]), true);
  assert.equal(looksLikeUnsubscribe("stop by our booth at the fair", ["stop"]), false);
  assert.equal(looksLikeUnsubscribe("remove us from your list", ["remove us"]), true);
});

test("没有命中额外关键词就不算", () => {
  assert.equal(looksLikeUnsubscribe("请给我报价", ["别发了"]), false);
});

test("List-Unsubscribe：token 可验证、不可伪造", () => {
  process.env.UNSUBSCRIBE_SECRET = "test-secret";
  const t = unsubToken(42);
  assert.equal(t.length, 32);
  assert.equal(verifyUnsubToken(42, t), true);
  assert.equal(verifyUnsubToken(43, t), false);
  assert.equal(verifyUnsubToken(42, "0".repeat(32)), false);
});

test("List-Unsubscribe：mailto 链接带 token", () => {
  process.env.UNSUBSCRIBE_SECRET = "test-secret";
  const link = unsubscribeMailto(42, "sales@example.com");
  assert.ok(link?.startsWith("mailto:sales@example.com?subject=unsubscribe%20"));
  assert.ok(link?.includes(unsubToken(42)));
});

test("List-Unsubscribe：主题解析容忍 Re:/Fwd:", () => {
  process.env.UNSUBSCRIBE_SECRET = "test-secret";
  const t = unsubToken(7);
  assert.equal(parseUnsubSubject(`unsubscribe ${t}`), t);
  assert.equal(parseUnsubSubject(`Re: unsubscribe ${t}`), t);
  assert.equal(parseUnsubSubject(`Fwd: UNSUBSCRIBE ${t}`), t);
  assert.equal(parseUnsubSubject("unsubscribe"), null);
  assert.equal(parseUnsubSubject("hello"), null);
});
