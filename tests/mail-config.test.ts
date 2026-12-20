import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('mailbox identity and signature come from settings even without SMTP environment variables', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'maildesk-config-test-'));
  process.env.DATA_DIR = dir;
  delete process.env.SMTP_FROM_EMAIL;
  try {
    const { saveAppConfig, getSignature } = await import('../lib/app-config.ts');
    const { ingestInbound } = await import('../lib/inbound.ts');
    const { smtpFromEnv } = await import('../lib/mail/send.ts');
    saveAppConfig({
      smtp: { host:'smtp.example.org',port:465,secure:true,user:'demo',pass:'',fromEmail:'desk@example.org',fromName:'Demo' },
      signature:'Robin Lee'
    });
    assert.equal(smtpFromEnv().fromEmail,'desk@example.org');
    assert.equal(getSignature(),'Robin Lee');
    const result = await ingestInbound({
      fromEmail:'Desk@example.org', messageId:'self@example.org', date:new Date(), subject:'Check', text:'Test'
    });
    assert.equal(result.kind,'ignored');
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});
