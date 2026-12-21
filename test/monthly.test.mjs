import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { previousMonth, monthlyPeriod, buildMonthlyReport, buildMonthlyAdminReport, monthlyReportPDF, monthlyScores, monthlyReportHTML, monthlyDispatch, signSession } from '../site/_worker.js';
import { platformScores } from '../site/graph-data.js';
import { emptyEvaluation } from '../site/evaluation.js';
const NOW = new Date('2026-12-01T13:00:00Z');
const older = { at: '2026-10-31T12:00:00Z', levers: { inmail: 20, savedLeads: 40, find: 60, engage: 60 } };
const first = { at: '2026-11-05T12:00:00Z', levers: { inmail: 40, savedLeads: 40, find: 60, engage: 40 } };
const last = { at: '2026-11-29T12:00:00Z', levers: { inmail: 60, savedLeads: 60, find: 70, engage: 40 }, inmailAvailable: 17 };
const future = { at: '2026-12-01T10:00:00Z', levers: { inmail: 100, savedLeads: 100, find: 100, engage: 100 }, inmailAvailable: 50 };
const november = { ...emptyEvaluation(), credits: { asOf: '2026-11-30', inmailSpent: 33, inmailAvailable: 17, connections: 6000, inviteAllowance: 200, invitesSent: 100, invitesAvailable: 100 }, page: { name: 'Page', allowance: 250, balance: 90, balanceAt: '2026-11-30', entries: [{ date: '2026-11-29', sent: 20 }] } };
const december = { ...emptyEvaluation(), credits: { asOf: '2026-12-01', inmailSpent: 1, inmailAvailable: 50 }, page: { ...november.page, allowance: 500, balance: 500, balanceAt: '2026-12-01', entries: [{ date: '2026-11-29', sent: 20 }, { date: '2026-12-01', sent: 10 }] } };

function fakeKV() {
  const map = new Map();
  return { map, get: async (k) => map.get(k) ?? null, put: async (k, v) => map.set(k, String(v)), delete: async k => map.delete(k),
    list: async ({ prefix = '' } = {}) => ({ keys: [...map.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
}
const env0 = () => ({ GAUGE_KV: fakeKV(), SESSION_SECRET: 's', LINKEDIN_CLIENT_SECRET: 'x', RESEND_API_KEY: 'test', MONTHLY_REPORTS_ENABLED: 'true' });
async function call(env, path, sub, method = 'GET', body) {
  const cookie = sub ? 'gauge_session=' + await signSession({ sub, name: sub, email: sub + '@example.com', exp: Math.floor(Date.now() / 1000) + 60 }, 's') : '';
  return worker.fetch(new Request('https://gauge.gershon.ai' + path, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), env);
}

test('previous calendar month handles January, leap years and full-month boundaries', () => {
  assert.equal(previousMonth(new Date('2027-01-01')), '2026-12');
  assert.equal(previousMonth(NOW), '2026-11');
  assert.equal(monthlyPeriod('2024-02').days, 29);
  assert.equal(monthlyPeriod('2026-02').days, 28);
  assert.equal(monthlyPeriod('2026-13'), null);
  assert.equal(monthlyPeriod('../'), null);
});

test('monthly model matches dashboard scores and excludes future-month readings and balances', () => {
  const result = buildMonthlyReport('2026-11', { name: 'Member' }, [future, older, first, last], december, [{ evaluation: november }]);
  assert.equal(result.latestAt, last.at);
  assert.equal(result.readings, 2);
  assert.equal(result.rows[0].used, 33);
  assert.equal(result.rows[0].available, 17);
  assert.equal(result.rows[3].allowance, 250);
  assert.equal(result.rows[3].used, 20);
  assert.equal(result.rows[3].percent, 8);
  assert.equal(result.rows[3].lowerBound, true);
  assert.equal(result.scores.global.value, platformScores(last).global.value);
  assert.equal(monthlyScores(last).salesnav.value, platformScores(last).salesnav.value);
  assert.equal(result.previous.global.value, platformScores(older).global.value);
});

test('missing historical credit readings never borrow this month’s data or become zeros', () => {
  const result = buildMonthlyReport('2026-11', {}, [first, last, future], december);
  assert.equal(result.rows[0].used, null);
  assert.equal(result.rows[0].available, 17);
  assert.equal(result.rows[3].allowance, null);
  assert.equal(result.rows[3].percent, null);
  const empty = buildMonthlyReport('2026-10', {}, [last]);
  assert.equal(empty.scores.global.value, null);
  assert.equal(empty.readings, 0);
});

test('one-page HTML escapes member data and includes explicit coverage, credit basis and print controls', () => {
  const model = buildMonthlyReport('2026-11', { name: '<script>bad()</script>' }, [older, first, last], november);
  const html = monthlyReportHTML(model, true);
  assert.ok(html.includes('&lt;script&gt;bad()&lt;/script&gt;'));
  assert.ok(!html.includes('<script>bad()'));
  for (const value of ['November 2026', '@page{size:A4', 'Print / save PDF', '1/30 days logged', 'last weekly cycle', '50 new/month', 'Email preferences']) assert.ok(html.includes(value), value);
});

test('report routes enforce private member scope and preserve the selected month across sign-in', async () => {
  const env = env0();
  await env.GAUGE_KV.put('hist:a', JSON.stringify([last]));
  await env.GAUGE_KV.put('hist:b', JSON.stringify([{ ...last, levers: { inmail: 99 } }]));
  const signedOut = await call(env, '/monthly-report?month=2026-11');
  assert.equal(signedOut.status, 302);
  assert.match(signedOut.headers.get('Set-Cookie'), /gauge_report_month=2026-11/);
  const html = await (await call(env, '/monthly-report?month=2026-11&id=b', 'a')).text();
  assert.ok(html.includes('November 2026'));
  assert.ok(!html.includes('99%'));
  assert.equal((await call(env, '/monthly-report?month=2099-01', 'a')).status, 400);
});

test('monthly delivery is opt-in, fixed to stored recipients, and persistent across repeated scheduler calls', async () => {
  const env = env0();
  await env.GAUGE_KV.put('member:a', JSON.stringify({ id: 'a', name: 'Member', email: 'a@example.com', monthlyReports: true }));
  await env.GAUGE_KV.put('member:b', JSON.stringify({ id: 'b', email: 'b@example.com', monthlyReports: false }));
  await env.GAUGE_KV.put('hist:a', JSON.stringify([older, first, last]));
  const sent = []; const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body), key: init.headers['Idempotency-Key'] }); return Response.json({ id: 'mail1' }); };
  const request = () => new Request('https://gauge.gershon.ai/api/reports/monthly/send?to=evil@example.com', { method: 'POST' });
  try {
    assert.equal((await monthlyDispatch(request(), env, NOW)).status, 200);
    await monthlyDispatch(request(), env, NOW);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0].body.to, ['a@example.com']);
    assert.match(sent[0].body.subject, /November 2026/);
    assert.equal(sent[0].key, 'gauge-monthly-a-2026-11');
    assert.equal(sent[0].body.attachments[0].filename, 'Gauge-usage-2026-11.pdf');
    assert.ok(sent[0].body.attachments[0].content.startsWith('JVBERi0'));
    assert.deepEqual(sent[1].body.to, ['report@gershonconsulting.com']);
    assert.equal(sent[1].body.attachments[0].filename, 'Gauge-admin-2026-11.pdf');
    assert.ok(!sent[1].body.html.includes('a@example.com'));
    assert.ok(!sent[1].body.html.includes('b@example.com'));
    assert.equal(JSON.parse(env.GAUGE_KV.map.get('monthly:a:2026-11')).status, 'sent');
  } finally { globalThis.fetch = real; }
});

test('personal and admin PDF files have exactly one page and admin aggregation remains anonymous', () => {
  const report = buildMonthlyReport('2026-11', { name: 'Member' }, [older, first, last], november);
  const admin = buildMonthlyAdminReport('2026-11', [{ id: 'a', email: 'private@example.com' }], [report]);
  for (const model of [report, admin]) {
    const text = new TextDecoder().decode(monthlyReportPDF(model));
    assert.ok(text.startsWith('%PDF-1.4'));
    assert.ok(text.includes('/Count 1'));
    assert.equal((text.match(/\/Type \/Page\b/g) || []).length, 1);
    assert.ok(text.includes('November 2026'));
  }
  assert.ok(!JSON.stringify(admin).includes('private@example.com'));
  const next = buildMonthlyAdminReport('2026-11', [{ id: 'b' }], [report], admin);
  assert.equal(next.total, 2);
  assert.equal(next.scores.global.measured, 2);
  assert.equal(next.scores.global.value, admin.scores.global.value);
});

test('uncertain sends freeze their payload for retry and stop before provider deduplication expires', async () => {
  const env = env0();
  await env.GAUGE_KV.put('member:a', JSON.stringify({ id: 'a', name: 'Member', email: 'a@example.com', monthlyReports: true }));
  const request = () => new Request('https://gauge.gershon.ai/api/reports/monthly/send', { method: 'POST' });
  const real = globalThis.fetch; const payloads = [];
  globalThis.fetch = async (url, init) => { payloads.push(init.body); throw new Error('timeout'); };
  try {
    assert.equal((await monthlyDispatch(request(), env, NOW)).status, 502);
    await env.GAUGE_KV.put('hist:a', JSON.stringify([last]));
    assert.equal((await monthlyDispatch(request(), env, NOW)).status, 502);
    assert.equal(payloads[0], payloads[1]);
    assert.equal((await monthlyDispatch(request(), env, new Date('2026-12-02T13:00:00Z'))).status, 409);
    assert.equal(payloads.length, 2);
  } finally { globalThis.fetch = real; }
});

test('monthly settings default off and deleting an account removes archives, snapshots and delivery records', async () => {
  const env = env0();
  assert.equal((await (await call(env, '/api/settings', 'a')).json()).monthlyReports, false);
  await call(env, '/api/settings', 'a', 'POST', { monthlyReports: true });
  assert.equal((await (await call(env, '/api/settings', 'a')).json()).monthlyReports, true);
  await env.GAUGE_KV.put('evalhist:a', '[]');
  await env.GAUGE_KV.put('monthhist:a:2026-11', '{}');
  await env.GAUGE_KV.put('monthly:a:2026-11', '{}');
  await call(env, '/api/delete-me', 'a', 'POST');
  for (const key of ['evalhist:a', 'monthhist:a:2026-11', 'monthly:a:2026-11']) assert.equal(env.GAUGE_KV.map.has(key), false);
});
