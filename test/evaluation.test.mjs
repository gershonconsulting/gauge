import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { signSession, cleanEvaluation } from '../site/_worker.js';
import { emptyEvaluation, invitationVerdict, pageTotals, comparisonReading } from '../site/evaluation.js';

test('invitation evaluation distinguishes planning from actual sends and unknown readings', () => {
  assert.equal(invitationVerdict(null, 100).label, 'Not measured');
  assert.match(invitationVerdict({ week: 20 }, 100).text, /actual sends/);
  assert.match(invitationVerdict({ week: 120 }, 100).label, /Review pace/);
  assert.match(invitationVerdict({ week: 120 }, 200).label, /Below plan/);
  assert.match(invitationVerdict({ week: 100 }, 100).label, /check quality/);
});

test('Page totals use calendar months and seven calendar dates, without inventing missing days', () => {
  const entries = [{ date: '2026-02-28', sent: 9 }, { date: '2026-03-01', sent: 4 }, { date: '2026-03-03', sent: 0 }, { date: '2026-02-24', sent: 7 }];
  const totals = pageTotals(entries, new Date('2026-03-03T10:00:00Z'));
  assert.equal(totals.previousMonth.total, 16);
  assert.equal(totals.previousMonth.days, 28);
  assert.equal(totals.week.total, 13);
  assert.equal(totals.week.loggedDays, 3);
  assert.equal(totals.month.total, 4);
  assert.equal(pageTotals([], new Date('2026-03-03')).month.total, null);
  assert.equal(pageTotals([{ date: '2026-03-03', sent: 0 }], new Date('2026-03-03')).month.total, 0);
});

test('comparison uses an actual historical reading and gracefully handles short histories', () => {
  const items = ['2026-12-04', '2026-12-02', '2026-11-26'].map((at) => ({ at }));
  assert.equal(comparisonReading(items, 'previous'), items[1]);
  assert.equal(comparisonReading(items, '7'), items[2]);
  assert.equal(comparisonReading(items, '30'), items[2]);
  assert.equal(comparisonReading(items.slice(0, 1), '30'), null);
});

test('ledger validation rejects future/impossible dates, duplicate days and invalid counts; allows returned credits', () => {
  const now = new Date('2026-12-04');
  const raw = emptyEvaluation();
  raw.page = { name: 'Acme', allowance: 250, balance: 270, balanceAt: '2026-12-04', entries: [{ date: '2026-12-03', sent: 12 }] };
  assert.equal(cleanEvaluation(raw, now).page.balance, 270);
  for (const patch of [{ sent: -1 }, { sent: 1.5 }, { date: '2026-12-05' }, { date: '2026-02-30' }]) {
    assert.equal(cleanEvaluation({ ...raw, page: { ...raw.page, entries: [{ ...raw.page.entries[0], ...patch }] } }, now), null);
  }
  assert.equal(cleanEvaluation({ ...raw, page: { ...raw.page, entries: [raw.page.entries[0], raw.page.entries[0]] } }, now), null);
  assert.equal(cleanEvaluation({ ...raw, weeklyTarget: 0 }, now), null);
  assert.equal(cleanEvaluation({ ...raw, page: { ...raw.page, balanceAt: null } }, now), null);
  assert.equal(cleanEvaluation({ ...raw, secret: 'no', page: { ...raw.page, token: 'no' } }, now).secret, undefined);
});

test('evaluation API protects account data, persists corrections and deletes the ledger with the account', async () => {
  const data = new Map();
  const kv = { get: async (k) => data.get(k) ?? null, put: async (k, v) => data.set(k, v), delete: async (k) => data.delete(k), list: async () => ({ keys: [], list_complete: true }) };
  const env = { SESSION_SECRET: 'test', LINKEDIN_CLIENT_SECRET: 'x', GAUGE_KV: kv };
  const call = async (path, sub, method = 'GET', body, custom = env) => {
    const token = sub && await signSession({ sub, name: sub, exp: Math.floor(Date.now() / 1000) + 60 }, 'test');
    return worker.fetch(new Request('https://gauge.gershon.ai' + path, { method, headers: { ...(token ? { Cookie: 'gauge_session=' + token } : {}), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), custom);
  };
  assert.equal((await call('/api/evaluation')).status, 401);
  assert.equal((await call('/api/evaluation', 'a', 'DELETE')).status, 405);
  assert.equal((await call('/api/evaluation', 'a', 'POST', {}, { ...env, GAUGE_KV: null })).status, 503);
  assert.equal((await call('/api/evaluation', 'a', 'POST', {})).status, 400);
  const value = emptyEvaluation(); value.page.entries = [{ date: '2026-11-30', sent: 30 }];
  value.credits = { asOf: '2026-12-04', inmailAvailable: 38, inmailSpent: 12, connections: 6840, inviteAllowance: null, invitesSent: null, invitesAvailable: null };
  assert.equal((await call('/api/evaluation', 'a', 'POST', value)).status, 200);
  assert.equal((await (await call('/api/evaluation', 'a')).json()).evaluation.page.entries[0].sent, 30);
  assert.equal((await (await call('/api/evaluation', 'a')).json()).evaluation.credits.inmailSpent, 12);
  assert.equal((await (await call('/api/evaluation', 'b')).json()).evaluation.page.entries.length, 0);
  value.page.entries[0].sent = 20;
  await call('/api/evaluation', 'a', 'POST', value);
  assert.equal((await (await call('/api/evaluation', 'a')).json()).evaluation.page.entries[0].sent, 20);
  await call('/api/delete-me', 'a', 'POST');
  assert.equal(data.has('evaluation:a'), false);
});
