import {test} from 'node:test';
import assert from 'node:assert/strict';
import {withUnsubscribe} from '../lib/https-unsub.mjs';
import {sendMail,smtpConfigured} from '../lib/mail/send.ts';
import {verifyUnsubToken} from '../lib/unsub-token.ts';
import {isLocalRequest} from '../lib/local-guard.ts';

test('external hosts and origins rejected',()=>{
  assert.equal(isLocalRequest(new Request('http://localhost',{headers:{host:'example.org'}})),false);
  assert.equal(isLocalRequest(new Request('http://localhost',{headers:{host:'localhost',origin:'https://example.org'}})),false);
});
test('sending disabled by default',async()=>{
  delete process.env.MAIL_SEND_ENABLED;
  assert.equal(smtpConfigured(),false);
  await assert.rejects(sendMail({to:'test@example.com',subject:'test',text:'test',html:'test'},
    {host:'localhost',port:1,secure:false,fromEmail:'demo@example.com',fromName:'Demo'}),/disabled/);
});
test('unsubscribe stays local unless configured',()=>{
  process.env.UNSUBSCRIBE_SECRET='example-only-'.repeat(4);
  delete process.env.UNSUBSCRIBE_BASE_URL;
  const run=()=>withUnsubscribe({id:11},'demo@example.com','<div lang="en"></div>','Hello');
  assert.match(run().html,/mailto:demo@example.com/);
  assert.doesNotMatch(run().html,/https:/);
  process.env.UNSUBSCRIBE_BASE_URL='https://example.org';
  const result=run();
  const token=result.html.match(/unsubscribe\/11\/([a-f0-9]+)/)?.[1] || '';
  assert(verifyUnsubToken(11,token));
  assert(!verifyUnsubToken(12,token));
  process.env.UNSUBSCRIBE_BASE_URL='http://example.org';
  assert.throws(run);
});
