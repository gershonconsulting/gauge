// Gauge column of the weekly platform status report (2026-12-07).
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { gaugeMatrix } from '../site/_worker.js';

const now = Date.parse('2026-12-07T15:00:00Z');
const day = (n) => new Date(now - n * 86400e3).toISOString();
const members = [
  { id: 'a', email: 'Olivier@Attia.com', shareWithGershon: true, tests: 4, lastOverall: 72, lastAt: day(2) },
  { id: 'b', email: 'amos@x.com', shareWithGershon: true, tests: 1, lastOverall: 50, lastAt: day(45) },
  { id: 'c', email: 'private@x.com', shareWithGershon: false, tests: 9, lastOverall: 90, lastAt: day(1) },
  { id: 'd', email: 'new@x.com', shareWithGershon: true, tests: 0, lastOverall: null },
];
const people = [
  { key: '1', emails: ['olivier@attia.com', 'internal@gershonconsulting.com'] },
  { key: '2', emails: ['amos@x.com'] },
  { key: '3', emails: ['private@x.com'] },
  { key: '4', emails: ['nobody@x.com'] },
  { key: '5', emails: ['new@x.com'] },
];

test('colours and privacy', () => {
  const r = Object.fromEntries(gaugeMatrix(people, members, now).map((x) => [x.key, x]));
  assert.equal(r['1'].level, 'green'); assert.equal(r['1'].ok, true); assert.match(r['1'].note, /^Grade B · 72%$/);
  assert.equal(r['2'].level, 'orange'); assert.match(r['2'].note, /no scan for 45d/);
  // Not shared and no account read exactly the same.
  assert.deepEqual(r['3'], r['4'] && { ...r['4'], key: '3' });
  assert.equal(r['3'].note, 'no shared result'); assert.equal(r['3'].ok, false);
  assert.equal(r['5'].note, '0 tests'); assert.equal(r['5'].ok, false);
});

test('endpoint refuses a wrong secret and GET', async () => {
  const env = { GAUGE_KV: { list: async () => ({ keys: [], list_complete: true }), get: async () => null } };
  const bad = await worker.fetch(new Request('https://gauge.gershon.ai/api/matrix-stats', { method: 'POST', body: JSON.stringify({ secret: 'nope', people }) }), env);
  assert.equal(bad.status, 401);
  const get = await worker.fetch(new Request('https://gauge.gershon.ai/api/matrix-stats'), env);
  assert.equal(get.status, 405);
});
