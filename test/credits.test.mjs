import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { cleanEvaluation, signSession } from '../site/_worker.js';
import { emptyEvaluation } from '../site/evaluation.js';
import { usedPercent } from '../site/credits.js';
import { scoreTone } from '../site/status-colors.js';

test('usage percentages preserve unknown, real zero, and reuse above the monthly allocation', () => {
  assert.equal(usedPercent(null, 50), null);
  assert.equal(usedPercent(12, null), null);
  assert.equal(usedPercent(0, 50), 0);
  assert.equal(usedPercent(60, 50), 120);
  assert.equal(usedPercent(6840, 30000), 22.8);
  assert.equal(usedPercent(12, 0), null);
});
test('status palette uses reference thresholds and preserves unknown readings', () => {
  assert.equal(scoreTone(null), 'neutral');
  assert.equal(scoreTone(39), 'bad');
  assert.equal(scoreTone(40), 'warn');
  assert.equal(scoreTone(70), 'good');
  assert.equal(scoreTone(50, 50), 'good');
});
test('manual credit figures are dated, bounded, sanitized and optional for older accounts', () => {
  const data = { ...emptyEvaluation(), credits: { asOf: '2026-12-04', inmailAvailable: 150, inmailSpent: 60, connections: 6840, inviteAllowance: null, names: ['private'] } };
  const out = cleanEvaluation(data, new Date('2026-12-04'));
  assert.equal(out.credits.inmailAvailable, 150);
  assert.equal(out.credits.names, undefined);
  assert.equal(out.credits.invitesSent, null);
  assert.equal(cleanEvaluation({ ...data, credits: { ...data.credits, connections: 30001 } }), null);
  assert.equal(cleanEvaluation({ ...data, credits: { ...data.credits, inmailSpent: -1 } }), null);
  assert.equal(cleanEvaluation({ ...data, credits: { ...data.credits, asOf: '2099-01-01' } }), null);
  assert.ok(cleanEvaluation(emptyEvaluation()));
});
test('a new signed-in sync stores only a validated available InMail count with its history', async () => {
  const map = new Map();
  const kv = { get: async k => map.get(k) ?? null, put: async (k, v) => map.set(k, v), delete: async k => map.delete(k), list: async () => ({ keys: [], list_complete: true }) };
  const token = await signSession({ sub: 'credits', name: 'Test', exp: Math.floor(Date.now() / 1000) + 60 }, 's');
  const env = { SESSION_SECRET: 's', LINKEDIN_CLIENT_SECRET: 'x', GAUGE_KV: kv };
  for (const value of [150, -1, '50']) {
    const res = await worker.fetch(new Request('https://gauge.gershon.ai/api/grade', { method: 'POST', headers: { Cookie: 'gauge_session=' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ overall: 60, grade: 'C', inmailAvailable: value }) }), env);
    assert.equal(res.status, 200);
  }
  const rows = JSON.parse(map.get('hist:credits'));
  assert.equal(rows.filter(row => row.inmailAvailable === 150).length, 1);
  assert.equal(rows.filter(row => row.inmailAvailable !== undefined).length, 1);
});
