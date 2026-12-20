import test from "node:test";
import assert from "node:assert/strict";
import {simpleParser} from "mailparser";
import {detectBounce} from "../lib/mail/bounce.ts";

async function report(text:string) {
  const raw = ["From: Postmaster@example.org","Subject: Undelivered","Content-Type: text/plain; charset=utf-8","",text].join("\r\n");
  return detectBounce(raw,await simpleParser(raw));
}
test("quantity is not an SMTP status",async()=>{
 const r=await report("500 × Sample 无法发送到 a@example.com 退信原因 发送尝试已经持续进行了 4 小时");
 assert.equal(r?.status,undefined);
 assert.equal(r?.permanent,false);
 assert.match(r!.reason,/超时/);
});
test("access denied overrides product quantity",async()=>{
 const r=await report("500 units 无法发送到 a@example.com said:&nbsp;550&nbsp;5.4.1 Access denied");
 assert.equal(r?.status,"5.4.1");
 assert.equal(r?.permanent,false);
});
test("diagnostic for unknown user under generic DSN",async()=>{
 const r=await report("said: 550 No Such User Here\nFinal-Recipient: rfc822; a@example.com\nAction: failed\nStatus: 5.0.0");
 assert.equal(r?.permanent,true);
});
test("delivery delay is not a final failure",async()=>{
 assert.equal(await report("Final-Recipient: rfc822; a@example.com\nAction: delayed\nStatus: 4.2.2"),undefined);
});
test("policy blocks do not invalidate a recipient",async()=>{
 const r=await report("Final-Recipient: rfc822; a@example.com\nAction: failed\nStatus: 5.7.133");
 assert.equal(r?.permanent,false);
});
