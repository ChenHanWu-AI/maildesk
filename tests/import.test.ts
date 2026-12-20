import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";

import {
  normalizeEmail,
  isRoleMailbox,
  guessCountry,
  validateRows,
  suggestMapping,
  readSheet,
  extractRows,
  type PreviewRow,
} from "../lib/import/parse.ts";

test("邮箱规范化：大小写 / 空格 / 姓名包裹", () => {
  assert.deepEqual(normalizeEmail("  John.Smith@ACME.com "), { ok: true, email: "john.smith@acme.com" });
  assert.deepEqual(normalizeEmail("John Smith <john@acme.com>"), { ok: true, email: "john@acme.com" });
});

test("邮箱规范化：全角字符", () => {
  const r = normalizeEmail("ａｂｃ＠ｅｘａｍｐｌｅ．ｃｏｍ");
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.email, "abc@example.com");
});

test("邮箱规范化：一行多个邮箱只取第一个", () => {
  const r = normalizeEmail("a@x.com; b@y.com");
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.email, "a@x.com");
});

test("邮箱规范化：错误样本必须被拒", () => {
  for (const bad of [
    "",
    "abc",
    "a@b",
    "a b@c.com",
    "a..b@c.com",
    ".a@b.com",
    "a@-b.com",
    "'john@acme.com",
    "-a@b.com",
    "a-@b.com",
  ]) {
    assert.equal(normalizeEmail(bad).ok, false, `"${bad}" 应被拒`);
  }
});

test("角色邮箱识别", () => {
  assert.equal(isRoleMailbox("info@acme.com"), true);
  assert.equal(isRoleMailbox("purchase@acme.com"), true);
  assert.equal(isRoleMailbox("john.smith@acme.com"), false);
});

test("国家识别：猜不到就返回 null，不瞎猜", () => {
  assert.equal(guessCountry("1200 Industrial Rd, Houston, TX 77001, USA"), "USA");
  assert.equal(guessCountry("Sveavagen 45, 111 34 Stockholm, Sweden"), "Sweden");
  assert.equal(guessCountry("Somewhere unknown"), null);
});

test("表头自动映射", () => {
  const m = suggestMapping(["邮箱", "客户名称", "客户地址", "公司"]);
  assert.equal(m.email, 0);
  assert.equal(m.name, 1);
  assert.equal(m.address, 2);
  assert.equal(m.company, 3);
});

test("validateRows：四类结果分得清", () => {
  const rows: PreviewRow[] = [
    { row: 2, email: "a@x.com", name: "A", address: "", company: "" },
    { row: 3, email: "A@X.com", name: "A dup", address: "", company: "" },
    { row: 4, email: "bad-email", name: "B", address: "", company: "" },
    { row: 5, email: "existing@x.com", name: "C", address: "", company: "" },
    { row: 6, email: "unsub@x.com", name: "D", address: "", company: "" },
    { row: 7, email: "e@x.com", name: "", address: "Berlin, Germany", company: "" },
  ];
  const res = validateRows(rows, {
    existing: new Set(["existing@x.com"]),
    suppressed: new Set(["unsub@x.com"]),
  });

  assert.equal(res.valid.length, 2);
  assert.deepEqual(res.valid.map((v) => v.email), ["a@x.com", "e@x.com"]);
  assert.deepEqual(res.repeatedInFile, [3]);
  assert.deepEqual(res.duplicates, [5]);
  assert.deepEqual(res.suppressed, [6]);
  assert.equal(res.invalid.length, 1);
  assert.equal(res.invalid[0]!.row, 4);
  // 名字为空时用邮箱前缀兜底，不能是空串
  assert.equal(res.valid[1]!.name, "e");
});

test("readSheet + extractRows：真实 xlsx 往返", () => {
  const ws = XLSX.utils.aoa_to_sheet([
    ["邮箱", "客户名称", "客户地址"],
    ["john@acme.com", "John", "Houston, USA"],
    ["", "", ""],
    ["bad", "X", ""],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "客户导入");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

  const sheet = readSheet(buf);
  assert.deepEqual(sheet.headers, ["邮箱", "客户名称", "客户地址"]);

  const mapping = suggestMapping(sheet.headers);
  const rows = extractRows(sheet.rows, mapping);
  assert.equal(rows.length, 2); // 空行被跳过，但行号仍然对齐
  assert.equal(rows[0]!.email, "john@acme.com");
  assert.equal(rows[0]!.row, 2);
  assert.equal(rows[1]!.row, 4); // 中间隔着空行，行号必须跟 Excel 对得上
});
