import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderTemplate,escapeHtml} from '../lib/template.ts';
import {withUnsubscribe} from '../lib/https-unsub.mjs';

const catalog=JSON.parse(readFileSync(new URL('../lib/manual-offers.json',import.meta.url),'utf8'));
for (const id of ['quote','sample','followup','meeting','en','de','nl','nb']) {
  test('render '+id+' without remote assets or unresolved fields',()=>{
    const entry=catalog[id];
    const vars={name:'Alex',company:escapeHtml('A & B <West>'),signature:'Robin'};
    const html=renderTemplate(entry.html,vars);
    assert(!/\{\{|<West>|<img|<script|https?:/i.test(html));
    assert.match(html,/A &amp; B &lt;West&gt;/);
    assert.match(html,/Robin/);
    assert(!renderTemplate(entry.subject,vars).includes('{{'));
    process.env.UNSUBSCRIBE_SECRET='test-only-'.repeat(5);
    delete process.env.UNSUBSCRIBE_BASE_URL;
    const out=withUnsubscribe({id:1},'sender@example.org',html,'Hello');
    assert.match(out.headers['List-Unsubscribe'],/^<mailto:/);
    assert(out.html.startsWith(html));
  });
}
