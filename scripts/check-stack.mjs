// Run from the host after starting the default Compose stack.
// Only GET requests to local endpoints. No contacts are created or emailed.
import assert from 'node:assert/strict';
const base = 'http://127.0.0.1:3210';

async function get(path, headers={}) {
  return fetch(base + path, {
    redirect: 'error', headers, signal: AbortSignal.timeout(15000)
  });
}

const status = await get('/api/health');
assert.equal(status.status, 200);
const health = await status.json();
assert.equal(health.ok, true);
assert.equal(health.store, 'postgres');
const foreign = await get('/api/health', { Origin: 'https://example.org' });
assert.equal(foreign.status, 403);
for (const route of ['/', '/setup', '/customers', '/campaigns', '/settings']) {
  const res = await get(route);
  assert.equal(res.status, 200, route);
  const page = await res.text();
  assert(page.includes('<title>邮件工作台</title>') && page.includes('class="sidebar"'), route);
  if (route === '/campaigns') {
    assert(page.includes('manual-template'));
    assert(page.includes('询价确认'));
  }
}
console.log('Local UI, PostgreSQL and cross-origin checks passed.');
