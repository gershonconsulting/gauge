// Gauge — gauge.gershon.ai
// Cloudflare Pages advanced-mode worker: LinkedIn sign-in + session, static assets for the rest.
// Secrets (set in Cloudflare, never in this repo): LINKEDIN_CLIENT_SECRET, SESSION_SECRET.

const DEFAULTS = {
  LINKEDIN_CLIENT_ID: '86rofazxdl07cq', // public identifier, not a secret
  REDIRECT_URI: 'https://gauge.gershon.ai/api/auth/linkedin/callback',
  // Sign-in only. Gauge never posts, so w_member_social is deliberately NOT requested.
  SCOPE: 'openid profile email',
};
const SESSION_COOKIE = 'gauge_session';
const STATE_COOKIE = 'gauge_oauth_state';
const NEXT_COOKIE = 'gauge_next';
const NEXT_OK = new Set(['/', '/report', '/app', '/admin', '/monthly-report', '/monthly-admin-report']);
const SESSION_TTL = 60 * 60 * 24 * 30; // 30 days
const STATE_TTL = 600; // 10 minutes

const enc = new TextEncoder();
const dec = new TextDecoder();

// Only one secret has to be set by hand (LINKEDIN_CLIENT_SECRET). The session signing key is
// derived from it unless SESSION_SECRET is set explicitly.
async function cfg(env) {
  const clientSecret = env.LINKEDIN_CLIENT_SECRET || '';
  let sessionSecret = env.SESSION_SECRET || '';
  if (!sessionSecret && clientSecret) {
    const key = await crypto.subtle.importKey('raw', enc.encode(clientSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    sessionSecret = b64url(await crypto.subtle.sign('HMAC', key, enc.encode('gauge-session-v1')));
  }
  return {
    clientId: env.LINKEDIN_CLIENT_ID || DEFAULTS.LINKEDIN_CLIENT_ID,
    clientSecret,
    sessionSecret,
    redirectUri: env.LINKEDIN_REDIRECT_URI || DEFAULTS.REDIRECT_URI,
  };
}

function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signSession(payload, secret) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}
export async function readSession(token, secret) {
  if (!token || !secret) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64url(sig), enc.encode(body));
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(unb64url(body)));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function cookies(request) {
  const out = {};
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
function setCookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}
function redirect(location, cookieList = []) {
  const h = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  for (const c of cookieList) h.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers: h });
}
const fail = (code) => redirect(`/?error=${encodeURIComponent(code)}`, [setCookie(STATE_COOKIE, '', 0)]);

async function start(request, env) {
  const c = await cfg(env);
  if (!c.clientSecret || !c.sessionSecret) return redirect('/?error=not_configured');
  const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
  const u = new URL('https://www.linkedin.com/oauth/v2/authorization');
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', c.clientId);
  u.searchParams.set('redirect_uri', c.redirectUri);
  u.searchParams.set('state', state);
  u.searchParams.set('scope', DEFAULTS.SCOPE);
  const next = new URL(request.url).searchParams.get('next');
  const list = [setCookie(STATE_COOKIE, state, STATE_TTL)];
  if (NEXT_OK.has(next)) list.push(setCookie(NEXT_COOKIE, next, STATE_TTL));
  return redirect(u.toString(), list);
}

async function callback(request, env) {
  const c = await cfg(env);
  if (!c.clientSecret || !c.sessionSecret) return fail('not_configured');
  const url = new URL(request.url);
  if (url.searchParams.get('error')) return fail('cancelled');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const expected = cookies(request)[STATE_COOKIE];
  if (!code || !state || !expected || state !== expected) return fail('state_mismatch');

  const tokenRes = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: c.clientId,
      client_secret: c.clientSecret,
      redirect_uri: c.redirectUri,
    }),
  });
  if (!tokenRes.ok) return fail('token_exchange_failed');
  const token = await tokenRes.json();
  if (!token.access_token) return fail('token_exchange_failed');

  const meRes = await fetch('https://api.linkedin.com/v2/userinfo', {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!meRes.ok) return fail('profile_failed');
  const me = await meRes.json();
  if (!me.sub) return fail('profile_failed');

  // The LinkedIn access token is discarded here: Gauge only needs to know who signed in.
  const session = await signSession(
    {
      sub: me.sub,
      name: me.name || '',
      picture: me.picture || '',
      email: me.email || '',
      exp: Math.floor(Date.now() / 1000) + SESSION_TTL,
    },
    c.sessionSecret,
  );
  if (env.GAUGE_KV) {
    try {
      const [member, created] = await ensureMember(env.GAUGE_KV, { sub: me.sub, name: me.name, picture: me.picture, email: me.email });
      if (created) {
        await attribute(env.GAUGE_KV, member, cookies(request)[REF_COOKIE]);
        const src = srcOf(request);
        if (src) {
          member.src = src;
          await putJson(env.GAUGE_KV, `member:${member.id}`, member);
          await bumpCampaign(env.GAUGE_KV, src, 'signin');
        }
      }
    } catch {} // storage trouble must never block sign-in
  }
  const next = cookies(request)[NEXT_COOKIE];
  return redirect(NEXT_OK.has(next) ? next : '/', [
    setCookie(SESSION_COOKIE, session, SESSION_TTL),
    setCookie(STATE_COOKIE, '', 0),
    setCookie(NEXT_COOKIE, '', 0),
    setCookie(REF_COOKIE, '', 0),
  ]);
}

// ---------------------------------------------------------------------------------------------
// Storage (KV namespace bound as GAUGE_KV). Everything below degrades to a clear
// "storage_not_configured" answer when it is not bound. Keys per member <id> (LinkedIn "sub"):
//   member:<id>   profile from sign-in, settings, invite code, inviter, last/prev/best overall
//   latest:<id>   latest scores (same record main has always written)
//   hist:<id>     array of tests (scores and date only), newest last, capped at HISTORY_CAP
//   invites:<id>  { signedIn: [ids], graded: [ids] } people this member invited (capped)
//   ref:<code>    -> member id, for invite links
//   rate:<id>:<YYYY-MM-DD>  saves today (rate limit)
//   stats:global  { users, hist: [21 buckets of 5 points] } so the percentile needs no scan
const TTL = 60 * 60 * 24 * 730; // 24 months
export const HISTORY_CAP = 100;
export const INVITES_CAP = 200;
export const CIRCLE_CAP = 50;
export const SAVES_PER_DAY = 20;
export const MIN_USERS_FOR_PERCENTILE = 20;
const REF_COOKIE = 'gauge_ref';
const REF_TTL = 60 * 60 * 24 * 30;
const REF_RE = /^[a-z2-9]{8}$/;
// Campaign tag: gauge.gershon.ai/?src=spotlight. Anonymous counters per tag, no personal data:
//   camp:<src>  { visit, report, signin, saved, first, last }
const SRC_COOKIE = 'gauge_src';
const SRC_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const CAMPAIGN_EVENTS = ['visit', 'report', 'signin', 'saved'];
const srcOf = (request) => {
  const v = cookies(request)[SRC_COOKIE];
  return v && SRC_RE.test(v) ? v : null;
};
export async function bumpCampaign(kv, src, type) {
  if (!kv || !src || !SRC_RE.test(src) || !CAMPAIGN_EVENTS.includes(type)) return false;
  const c = (await getJson(kv, `camp:${src}`)) || { first: new Date().toISOString() };
  c[type] = (c[type] || 0) + 1;
  c.last = new Date().toISOString();
  await putJson(kv, `camp:${src}`, c); // approximate under concurrent writes (KV has no transactions)
  return true;
}
export async function campaigns(kv) {
  const out = [];
  let cursor;
  for (let page = 0; page < 5; page++) {
    const r = await kv.list({ prefix: 'camp:', cursor });
    for (const k of r.keys) {
      const c = await getJson(kv, k.name);
      if (c) out.push({ src: k.name.slice(5), visit: c.visit || 0, report: c.report || 0, signin: c.signin || 0, saved: c.saved || 0, first: c.first || null, last: c.last || null });
    }
    if (r.list_complete || !r.cursor) break;
    cursor = r.cursor;
  }
  return out.sort((a, b) => b.visit - a.visit || b.report - a.report);
}

// POST /api/event {type:"report"}: the report page opened with fresh figures. Counted only for
// visitors who arrived through a campaign link (gauge_src cookie); nothing about the person is kept.
async function campaignEvent(request, env) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  if (body?.type !== 'report') return json({ error: 'bad_request' }, 400);
  const src = srcOf(request);
  if (!src || !env.GAUGE_KV) return json({ counted: false });
  return json({ counted: await bumpCampaign(env.GAUGE_KV, src, 'report') });
}

const score = (v) => (Number.isInteger(v) && v >= 0 && v <= 100 ? v : null);
const LEVER_IDS = ['inmail', 'invites', 'savedAccounts', 'savedLeads', 'groups', 'find', 'engage', 'lists', 'pageVisitors'];

// Same bands as site/score.js gradeFor (kept here so this worker stays a single file; a test checks they agree).
export function gradeFor(v) {
  if (v == null) return null;
  for (const [g, min] of [['A', 85], ['B', 70], ['C', 55], ['D', 40]]) if (v >= min) return g === 'A' || v < min + 10 ? g : g + '+';
  return 'F';
}
export const bucketOf = (v) => Math.min(20, Math.floor(v / 5));

// Share of the other members whose latest overall is below yours (half of those in your 5-point bucket
// count as below). null until at least MIN_USERS_FOR_PERCENTILE members have a test.
export function percentile(stats, overall) {
  if (!stats || !Array.isArray(stats.hist) || overall == null) return null;
  const users = stats.users || 0;
  if (users < MIN_USERS_FOR_PERCENTILE) return null;
  const b = bucketOf(overall);
  let below = 0;
  for (let i = 0; i < b; i++) below += stats.hist[i] || 0;
  const same = Math.max(0, (stats.hist[b] || 0) - 1);
  return Math.max(0, Math.min(100, Math.round((100 * (below + same / 2)) / (users - 1))));
}

async function getJson(kv, key) {
  const v = await kv.get(key);
  if (v == null) return null;
  try { return JSON.parse(v); } catch { return null; }
}
const putJson = (kv, key, value) => kv.put(key, JSON.stringify(value), { expirationTtl: TTL });

function newCode() {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (const b of crypto.getRandomValues(new Uint8Array(8))) out += abc[b % abc.length];
  return out;
}

// Create or refresh the member record from the session. Returns [member, created].
async function ensureMember(kv, s) {
  let m = await getJson(kv, `member:${s.sub}`);
  const created = !m;
  if (!m) {
    let code = newCode();
    for (let i = 0; i < 3 && (await kv.get(`ref:${code}`)); i++) code = newCode();
    m = { id: s.sub, code, invitedBy: null, showName: false, createdAt: new Date().toISOString(),
      tests: 0, lastOverall: null, lastAt: null, prevOverall: null, best: null };
    await kv.put(`ref:${code}`, s.sub, { expirationTtl: TTL });
  }
  const fresh = { name: s.name || '', picture: s.picture || '', email: s.email || '' };
  const changed = created || Object.keys(fresh).some((k) => m[k] !== fresh[k]);
  Object.assign(m, fresh);
  if (changed) await putJson(kv, `member:${s.sub}`, m); // reads do not write unless the profile changed
  return [m, created];
}

// Invite attribution: only for a member created by this sign-in, only once, never to oneself,
// and only to an inviter who exists. The first ref cookie set wins (see the landing-page handler).
export async function attribute(kv, member, code) {
  if (!code || !REF_RE.test(code) || member.invitedBy) return false;
  const inviter = await kv.get(`ref:${code}`);
  if (!inviter || inviter === member.id) return false;
  if (!(await kv.get(`member:${inviter}`))) return false;
  member.invitedBy = inviter;
  await putJson(kv, `member:${member.id}`, member);
  const inv = (await getJson(kv, `invites:${inviter}`)) || { signedIn: [], graded: [] };
  if (!inv.signedIn.includes(member.id)) inv.signedIn = [...inv.signedIn, member.id].slice(-INVITES_CAP);
  await putJson(kv, `invites:${inviter}`, inv);
  return true;
}

async function session(request, env) {
  return readSession(cookies(request)[SESSION_COOKIE], (await cfg(env)).sessionSecret);
}
const noStorage = (extra = {}) => json({ storage: false, error: 'storage_not_configured', ...extra });

// Accept a client test date only if it is a valid date within the last 7 days; otherwise use now.
function testDate(v) {
  const now = Date.now();
  const t = typeof v === 'number' ? v : typeof v === 'string' && v.length <= 40 ? Date.parse(v) : NaN;
  return new Date(Number.isFinite(t) && t <= now && t >= now - 7 * 86400000 ? t : now).toISOString();
}

// Full LinkedIn figures, opt-in (2026-11-24). Only for admin accounts (Gershon staff) who switch on
// "Send my full LinkedIn figures to my Gershon dashboard" (member.sendFigures, off by default). The
// report page sends `figures` only when that switch is on, and this worker checks it again. Only
// numbers are kept (counts, scores, percentages) — never names, list names, URLs or any text.
// Keys: figures:<id> (latest), fighist:<id> (≤ FIGHIST_CAP), feed:<email> (read by tools.gershoncrm.com
// through a read binding on this KV namespace). All three are removed when the switch goes off or on delete-me.
const FIGURE_GROUPS = ['ssi', 'invitations', 'dashboard', 'content', 'lists', 'salesnav', 'groups', 'page'];
const FIGHIST_CAP = 100;
// Weekly invitation counts kept with each test (numbers only) for the "Invitations sent per week" card:
// week = sent in the 7 days before the sync and still pending, prevWeek = sent 7–13 days before, pending = total pending.
export function cleanInvites(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const k of ['week', 'prevWeek', 'pending']) {
    const v = raw[k];
    if (Number.isInteger(v) && v >= 0 && v <= 100000) out[k] = v;
  }
  return out.week != null ? out : null;
}

export function cleanFigures(raw, depth = 0) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || depth > 2) return null;
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (depth === 0 && !FIGURE_GROUPS.includes(k)) continue;
    if (!/^[A-Za-z0-9]{1,30}$/.test(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9) out[k] = v;
    else if (v && typeof v === 'object' && !Array.isArray(v)) { const c = cleanFigures(v, depth + 1); if (c) out[k] = c; }
  }
  return Object.keys(out).length ? out : null;
}
const feedKey = (email) => `feed:${String(email || '').trim().toLowerCase()}`;
async function dropFigures(kv, s) {
  await Promise.all([kv.delete(`figures:${s.sub}`), kv.delete(`fighist:${s.sub}`), s.email ? kv.delete(feedKey(s.email)) : null]);
}

// Save the user's scores. Raw LinkedIn figures are stored only for an admin who switched on
// "send my full figures" (see above); the privacy policy lists exactly these fields.
export async function saveGrade(request, env) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const s = await session(request, env);
  if (!s) return json({ error: 'signed_out' }, 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const overall = score(body?.overall);
  if (overall == null || typeof body?.grade !== 'string' || body.grade !== gradeFor(overall)) return json({ error: 'bad_request' }, 400);
  const levers = {};
  for (const id of LEVER_IDS) if (score(body.levers?.[id]) != null) levers[id] = body.levers[id];
  const at = testDate(body.at);
  const record = {
    memberId: s.sub, name: s.name, email: s.email,
    overall, fill: score(body.fill), work: score(body.work), grade: gradeFor(overall), levers,
    at,
  };
  const kv = env.GAUGE_KV;
  if (!kv) return json({ saved: false, reason: 'storage_not_configured' });

  const day = new Date().toISOString().slice(0, 10);
  const rateKey = `rate:${s.sub}:${day}`;
  const count = parseInt((await kv.get(rateKey)) || '0', 10) || 0;
  if (count >= SAVES_PER_DAY) return json({ saved: false, error: 'rate_limited' }, 429);
  await kv.put(rateKey, String(count + 1), { expirationTtl: 60 * 60 * 48 });

  const [m] = await ensureMember(kv, s);
  const hist = (await getJson(kv, `hist:${s.sub}`)) || [];
  const entry = { at, overall, fill: record.fill, work: record.work, grade: record.grade, levers };
  const inv = cleanInvites(body.invites);
  if (inv) entry.inv = inv;
  if (Number.isInteger(body.inmailAvailable) && body.inmailAvailable >= 0 && body.inmailAvailable <= 100000) entry.inmailAvailable = body.inmailAvailable;
  const personalBest = hist.every((h) => overall > h.overall);
  hist.push(entry);
  hist.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  await putJson(kv, `hist:${s.sub}`, hist.slice(-HISTORY_CAP));
  const monthKey = `monthhist:${s.sub}:${at.slice(0, 7)}`;
  const archive = (await getJson(kv, monthKey)) || { count: 0, first: entry, items: [] };
  archive.count++; if (entry.at < archive.first.at) archive.first = entry;
  archive.items.push(entry); archive.items.sort((a, b) => a.at.localeCompare(b.at));
  archive.items = archive.items.slice(-HISTORY_CAP);
  await putJson(kv, monthKey, archive);
  await putJson(kv, `latest:${s.sub}`, record);

  let figuresSaved = false;
  const figures = cleanFigures(body.figures);
  if (figures && m.sendFigures === true && isAdmin(s, env)) {
    await putJson(kv, `figures:${s.sub}`, { at, figures });
    const fh = (await getJson(kv, `fighist:${s.sub}`)) || [];
    fh.push({ at, figures });
    fh.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    await putJson(kv, `fighist:${s.sub}`, fh.slice(-FIGHIST_CAP));
    if (s.email) await putJson(kv, feedKey(s.email), { memberId: s.sub, name: s.name, email: s.email, at, overall, fill: record.fill, work: record.work, grade: record.grade, levers, figures });
    figuresSaved = true;
  }

  // Global aggregate (approximate under concurrent writes; KV has no transactions).
  const stats = (await getJson(kv, 'stats:global')) || { users: 0, hist: Array(21).fill(0) };
  const firstTest = m.lastOverall == null;
  if (firstTest) stats.users++;
  else stats.hist[bucketOf(m.lastOverall)] = Math.max(0, (stats.hist[bucketOf(m.lastOverall)] || 0) - 1);
  stats.hist[bucketOf(overall)] = (stats.hist[bucketOf(overall)] || 0) + 1;
  await kv.put('stats:global', JSON.stringify(stats));

  m.prevOverall = m.lastOverall;
  m.lastOverall = overall;
  m.lastAt = at;
  m.best = Math.max(m.best ?? 0, overall);
  m.tests = (m.tests || 0) + 1;
  await putJson(kv, `member:${s.sub}`, m);

  if (firstTest && m.src) await bumpCampaign(kv, m.src, 'saved');
  if (firstTest && m.invitedBy) {
    const inv = (await getJson(kv, `invites:${m.invitedBy}`)) || { signedIn: [], graded: [] };
    if (!inv.graded.includes(s.sub)) {
      inv.graded = [...inv.graded, s.sub].slice(-INVITES_CAP);
      await putJson(kv, `invites:${m.invitedBy}`, inv);
    }
  }
  return json({ saved: true, personalBest, tests: m.tests, figuresSaved });
}

// Private, manually entered planning goals and company Page invitation ledger.
const evaluationDate = (d = new Date()) => d.toISOString().slice(0, 10);
const count = (n) => Number.isInteger(n) && n >= 0 && n <= 100000;
function validDate(s, today) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && evaluationDate(new Date(s)) === s && s <= today;
}
export function cleanEvaluation(raw, now = new Date()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Number.isInteger(raw.weeklyTarget) || raw.weeklyTarget < 1 || raw.weeklyTarget > 1000) return null;
  const p = raw.page;
  if (!p || typeof p !== 'object' || typeof p.name !== 'string' || p.name.length > 80 ||
      !Array.isArray(p.entries) || p.entries.length > 366) return null;
  const today = evaluationDate(now);
  for (const k of ['allowance', 'balance']) if (p[k] !== null && !count(p[k])) return null;
  if (p.balanceAt !== null && !validDate(p.balanceAt, today)) return null;
  if ((p.balance !== null || p.allowance !== null) && !p.balanceAt) return null;
  const seen = new Set();
  const entries = [];
  for (const e of p.entries) {
    if (!e || !validDate(e.date, today) || !count(e.sent) || seen.has(e.date)) return null;
    seen.add(e.date);
    entries.push({ date: e.date, sent: e.sent });
  }
  let credits;
  if (raw.credits !== undefined) {
    if (!raw.credits || typeof raw.credits !== 'object' || Array.isArray(raw.credits) || !validDate(raw.credits.asOf, today)) return null;
    credits = { asOf: raw.credits.asOf };
    for (const k of ['inmailAvailable', 'inmailSpent', 'connections', 'inviteAllowance', 'invitesSent', 'invitesAvailable']) {
      const value = raw.credits[k] ?? null;
      if (value !== null && !count(value)) return null;
      credits[k] = value;
    }
    if (credits.connections > 30000) return null;
  }
  return { weeklyTarget: raw.weeklyTarget, ...(credits ? { credits } : {}), page: { name: p.name.trim(), allowance: p.allowance,
    balance: p.balance, balanceAt: p.balanceAt, entries: entries.sort((a, b) => b.date.localeCompare(a.date)) } };
}

export function emptyEvaluation() {
  return { weeklyTarget: 100, page: { name: '', allowance: null, balance: null, balanceAt: null, entries: [] } };
}

async function evaluation(request, env) {
  const s = await session(request, env);
  if (!s) return json({ error: 'signed_out' }, 401);
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'method_not_allowed' }, 405);
  const kv = env.GAUGE_KV;
  if (!kv) return request.method === 'GET' ? noStorage({ evaluation: null }) : json({ storage: false, error: 'storage_not_configured' }, 503);
  const key = 'evaluation:' + s.sub;
  if (request.method === 'GET') return json({ evaluation: (await getJson(kv, key)) || emptyEvaluation() });
  const raw = await request.text();
  if (raw.length > 40000) return json({ error: 'too_large' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: 'bad_request' }, 400); }
  const value = cleanEvaluation(body);
  if (!value) return json({ error: 'invalid_evaluation' }, 400);
  const snapshots = (await getJson(kv, `evalhist:${s.sub}`)) || [];
  const day = evaluationDate();
  const retained = snapshots.filter((entry) => entry.at?.slice(0, 10) !== day);
  retained.push({ at: new Date().toISOString(), evaluation: value });
  await putJson(kv, `evalhist:${s.sub}`, retained.slice(-400));
  await putJson(kv, key, value);
  return json({ evaluation: value });
}

async function history(request, env) {
  const s = await session(request, env);
  if (!s) return json({ error: 'signed_out' }, 401);
  if (!env.GAUGE_KV) return noStorage({ items: [] });
  const hist = (await getJson(env.GAUGE_KV, `hist:${s.sub}`)) || [];
  return json({ storage: true, items: hist.slice(-HISTORY_CAP).reverse() });
}

async function settings(request, env) {
  const s = await session(request, env);
  if (!s) return json({ error: 'signed_out' }, 401);
  const kv = env.GAUGE_KV;
  if (request.method === 'GET') {
    if (!kv) return noStorage({ showName: false });
    const m = await getJson(kv, `member:${s.sub}`);
    return json({ storage: true, monthlyEmailReady: env.MONTHLY_REPORTS_ENABLED === 'true' && !!env.RESEND_API_KEY, monthlyReports: m?.monthlyReports === true, showName: m?.showName === true, shareWithGershon: m?.shareWithGershon === true,
      canSendFigures: isAdmin(s, env), sendFigures: isAdmin(s, env) && m?.sendFigures === true });
  }
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const hasShow = typeof body?.showName === 'boolean';
  const hasShare = typeof body?.shareWithGershon === 'boolean';
  const hasFig = typeof body?.sendFigures === 'boolean';
  const hasMonthly = typeof body?.monthlyReports === 'boolean';
  if (!hasShow && !hasShare && !hasFig && !hasMonthly) return json({ error: 'bad_request' }, 400);
  if (hasFig && !isAdmin(s, env)) return json({ error: 'forbidden' }, 403);
  if (!kv) return json({ storage: false, error: 'storage_not_configured' }, 503);
  const [m] = await ensureMember(kv, s);
  if (hasShow) m.showName = body.showName;
  if (hasMonthly) { m.monthlyReports = body.monthlyReports; m.monthlyReportsAt = body.monthlyReports ? new Date().toISOString() : null; }
  if (hasShare) {
    // Explicit consent for Gershon Consulting staff to see this member's name, email and scores
    // (Chrome Web Store Limited Use). Off by default; can be withdrawn at any time.
    m.shareWithGershon = body.shareWithGershon;
    m.shareAt = body.shareWithGershon ? new Date().toISOString() : null;
  }
  if (hasFig) {
    m.sendFigures = body.sendFigures;
    m.sendFiguresAt = body.sendFigures ? new Date().toISOString() : null;
    if (!body.sendFigures) await dropFigures(kv, s);
  }
  await putJson(kv, `member:${s.sub}`, m);
  return json({ storage: true, monthlyReports: m.monthlyReports === true, showName: m.showName === true, shareWithGershon: m.shareWithGershon === true,
    canSendFigures: isAdmin(s, env), sendFigures: isAdmin(s, env) && m.sendFigures === true });
}

async function invite(request, env) {
  const s = await session(request, env);
  if (!s) return json({ error: 'signed_out' }, 401);
  if (!env.GAUGE_KV) return noStorage();
  const [m] = await ensureMember(env.GAUGE_KV, s);
  const inv = (await getJson(env.GAUGE_KV, `invites:${s.sub}`)) || { signedIn: [], graded: [] };
  return json({ storage: true, code: m.code, link: `https://gauge.gershon.ai/?ref=${m.code}`,
    signedIn: inv.signedIn.length, graded: inv.graded.length });
}

// What other members may see of someone: name and photo only with the opt-in, never the email.
function publicView(m, me) {
  const show = m.showName === true;
  return {
    you: m.id === me, name: show ? m.name || 'Member' : 'Anonymous member', picture: show ? m.picture || '' : '',
    overall: m.lastOverall, prevOverall: m.prevOverall, lastAt: m.lastAt,
  };
}
const rank = (rows, key) => {
  const sorted = [...rows].sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1));
  return new Map(sorted.map((r, i) => [r, i + 1]));
};

async function compare(request, env) {
  const s = await session(request, env);
  if (!s) return json({ error: 'signed_out' }, 401);
  const kv = env.GAUGE_KV;
  if (!kv) return noStorage();
  const [me] = await ensureMember(kv, s);
  const inv = (await getJson(kv, `invites:${s.sub}`)) || { signedIn: [], graded: [] };
  const ids = [...new Set([s.sub, me.invitedBy, ...inv.signedIn.slice(-CIRCLE_CAP)].filter(Boolean))];
  const members = (await Promise.all(ids.map((id) => (id === s.sub ? me : getJson(kv, `member:${id}`))))).filter(Boolean);
  const rows = members.map((m) => ({ ...publicView(m, s.sub), invitedYou: m.id === me.invitedBy, invitedByYou: m.invitedBy === s.sub && m.id !== s.sub }));
  const graded = rows.filter((r) => r.overall != null);
  const now = rank(graded, 'overall');
  const before = rank(graded.map((r) => ({ r, v: r.prevOverall ?? r.overall })).map((x) => Object.assign(x.r, { _p: x.v })), '_p');
  const circle = graded
    .map((r) => {
      const hadPrev = r.prevOverall != null;
      const out = { ...r, rank: now.get(r), movement: hadPrev ? before.get(r) - now.get(r) : null, change: hadPrev ? r.overall - r.prevOverall : null };
      delete out._p;
      return out;
    })
    .sort((a, b) => a.rank - b.rank);
  const pending = rows.filter((r) => r.overall == null).length;
  const stats = await getJson(kv, 'stats:global');
  return json({ storage: true, circle, pendingInCircle: pending,
    global: { users: stats?.users || 0, minUsers: MIN_USERS_FOR_PERCENTILE, percentile: percentile(stats, me.lastOverall) } });
}

// Delete every record of the member, remove them from invite lists and the global aggregate, sign out.
export async function deleteMe(request, env) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const s = await session(request, env);
  if (!s) return json({ error: 'signed_out' }, 401);
  const out = { 'Set-Cookie': setCookie(SESSION_COOKIE, '', 0) };
  const kv = env.GAUGE_KV;
  if (!kv) return json({ deleted: true, storage: false }, 200, out);
  const id = s.sub;
  const m = await getJson(kv, `member:${id}`);
  const inv = await getJson(kv, `invites:${id}`);
  if (m?.invitedBy) {
    const up = await getJson(kv, `invites:${m.invitedBy}`);
    if (up) {
      up.signedIn = up.signedIn.filter((x) => x !== id);
      up.graded = up.graded.filter((x) => x !== id);
      await putJson(kv, `invites:${m.invitedBy}`, up);
    }
  }
  for (const other of inv?.signedIn || []) {
    const om = await getJson(kv, `member:${other}`);
    if (om && om.invitedBy === id) { om.invitedBy = null; await putJson(kv, `member:${other}`, om); }
  }
  if (m?.lastOverall != null) {
    const stats = await getJson(kv, 'stats:global');
    if (stats) {
      const b = bucketOf(m.lastOverall);
      stats.hist[b] = Math.max(0, (stats.hist[b] || 0) - 1);
      stats.users = Math.max(0, (stats.users || 0) - 1);
      await kv.put('stats:global', JSON.stringify(stats));
    }
  }
  const keys = [`evaluation:${id}`, `evalhist:${id}`, `member:${id}`, `latest:${id}`, `hist:${id}`, `invites:${id}`, `figures:${id}`, `fighist:${id}`];
  if (s.email) keys.push(feedKey(s.email));
  if (m?.code) keys.push(`ref:${m.code}`);
  for (const prefix of [`grade:${id}:`, `rate:${id}:`, `monthly:${id}:`, `monthhist:${id}:`]) {
    let cursor;
    for (let page = 0; page < 20; page++) {
      const r = await kv.list({ prefix, cursor });
      for (const k of r.keys) keys.push(k.name);
      if (r.list_complete || !r.cursor) break;
      cursor = r.cursor;
    }
  }
  for (const k of keys) await kv.delete(k);
  return json({ deleted: true, storage: true }, 200, out);
}

// Landing page with ?ref=<code>: remember the inviter for 30 days in a first-party cookie.
// The first inviter wins: an existing ref cookie is never replaced.
// With ?src=<campaign>: remember the campaign for 30 days and count one visit (first visit only).
async function landing(request, env) {
  const res = await env.ASSETS.fetch(request);
  const q = new URL(request.url).searchParams;
  const ref = q.get('ref');
  const src = (q.get('src') || '').toLowerCase();
  const jar = cookies(request);
  const add = [];
  if (ref && REF_RE.test(ref) && !jar[REF_COOKIE]) add.push(setCookie(REF_COOKIE, ref, REF_TTL));
  if (SRC_RE.test(src) && !jar[SRC_COOKIE]) {
    add.push(setCookie(SRC_COOKIE, src, REF_TTL));
    try { await bumpCampaign(env.GAUGE_KV, src, 'visit'); } catch {} // counting must never block the page
  }
  if (!add.length) return res;
  const out = new Response(res.body, res);
  for (const c of add) out.headers.append('Set-Cookie', c);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Admin (/admin) and the daily internal report. Only Gershon Consulting accounts listed in
// ADMIN_EMAILS can open it. Names, emails and scores are shown ONLY for members who ticked
// "Share my result with Gershon Consulting" (member.shareWithGershon === true); everyone else is
// counted in anonymous totals only (Chrome Web Store Limited Use, see /privacy).
export const ADMIN_EMAILS_DEFAULT = ['olivier@attia.com', 'olivier@gershonconsulting.com', 'oattia@gmail.com']; // olivier@attia.com = Olivier's LinkedIn sign-in email
export const REPORT_TO_DEFAULT = 'report@gershonconsulting.com';
// The only email Gauge sends is this internal report (fixed internal recipient), so it carries the GC prefix.
const REPORT_FROM = 'GC Gauge <gauge@gershon.ai>';
const SITE = 'https://gauge.gershon.ai';
const MEMBER_SCAN_PAGES = 20; // 20 x 1000 keys

export function adminEmails(env) {
  const extra = String(env.ADMIN_EMAILS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return new Set([...ADMIN_EMAILS_DEFAULT, ...extra]);
}
const isAdmin = (s, env) => !!s && !!s.email && adminEmails(env).has(String(s.email).toLowerCase());

async function adminSession(request, env) {
  const s = await session(request, env);
  if (!s) return [null, json({ error: 'signed_out' }, 401)];
  if (!isAdmin(s, env)) return [null, json({ error: 'forbidden' }, 403)];
  return [s, null];
}

async function allMembers(kv) {
  const ids = [];
  let cursor;
  for (let page = 0; page < MEMBER_SCAN_PAGES; page++) {
    const r = await kv.list({ prefix: 'member:', cursor });
    for (const k of r.keys) ids.push(k.name);
    if (r.list_complete || !r.cursor) break;
    cursor = r.cursor;
  }
  return (await Promise.all(ids.map((k) => getJson(kv, k)))).filter(Boolean);
}

const letter = (g) => (g ? g[0] : null);

// Pure: totals for everyone, named rows for consenting members only. sinceMs marks "new".
export function summarize(members, sinceMs = 0) {
  const byId = new Map(members.map((m) => [m.id, m]));
  const graded = members.filter((m) => m.lastOverall != null);
  const grades = { A: 0, B: 0, C: 0, D: 0, F: 0 };
  for (const m of graded) grades[letter(gradeFor(m.lastOverall))]++;
  const t = (v) => (v ? Date.parse(v) : 0);
  const shared = members.filter((m) => m.shareWithGershon === true);
  const row = (m) => ({
    id: m.id, name: m.name || '', email: m.email || '', picture: m.picture || '',
    joined: m.createdAt || null, tests: m.tests || 0, overall: m.lastOverall ?? null,
    grade: gradeFor(m.lastOverall ?? null), prev: m.prevOverall ?? null, best: m.best ?? null, lastAt: m.lastAt || null,
    invitedBy: m.invitedBy ? (byId.get(m.invitedBy)?.shareWithGershon ? byId.get(m.invitedBy).name : 'a member') : null,
    isNew: t(m.createdAt) >= sinceMs, testedRecently: t(m.lastAt) >= sinceMs,
  });
  const recentAll = members.filter((m) => t(m.lastAt) >= sinceMs);
  return {
    totals: {
      signedIn: members.length,
      graded: graded.length,
      tests: members.reduce((a, m) => a + (m.tests || 0), 0),
      average: graded.length ? Math.round(graded.reduce((a, m) => a + m.lastOverall, 0) / graded.length) : null,
      grades,
      invited: members.filter((m) => m.invitedBy).length,
      shared: shared.length,
      anonymous: members.length - shared.length,
    },
    since: sinceMs ? new Date(sinceMs).toISOString() : null,
    recent: {
      signedIn: members.filter((m) => t(m.createdAt) >= sinceMs).length,
      tested: recentAll.length,
      average: recentAll.length ? Math.round(recentAll.reduce((a, m) => a + (m.lastOverall ?? 0), 0) / recentAll.length) : null,
    },
    people: shared.map(row).sort((a, b) => t(b.lastAt || b.joined) - t(a.lastAt || a.joined)),
  };
}

async function adminSummary(request, env) {
  const [, err] = await adminSession(request, env);
  if (err) return err;
  if (!env.GAUGE_KV) return noStorage();
  const sinceMs = Date.now() - 86400000;
  return json({ storage: true, emailReady: !!env.RESEND_API_KEY, lastReport: await env.GAUGE_KV.get('daily:last'),
    ...summarize(await allMembers(env.GAUGE_KV), sinceMs), campaigns: await campaigns(env.GAUGE_KV) });
}

async function adminMember(request, env) {
  const [, err] = await adminSession(request, env);
  if (err) return err;
  const kv = env.GAUGE_KV;
  if (!kv) return noStorage();
  const id = new URL(request.url).searchParams.get('id') || '';
  const m = await getJson(kv, `member:${id}`);
  if (!m || m.shareWithGershon !== true) return json({ error: 'not_shared' }, 404);
  return json({ storage: true, ...summarize([m]).people[0], history: (await getJson(kv, `hist:${id}`)) || [] });
}

// Gershon.AI email subject standard (Olivier, 2026-12-01): TOOL by Gershon.AI - CLIENT - What - el1 · el2
// Same as gaSubject() in gershonconsulting/radar supabase/functions/_shared/ga-subject.js (kept inline:
// site/ is a direct-upload Pages project, so _worker.js must stay a single self-contained file).
export function gaSubject(tool, client, what, elements = []) {
  const clean = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  const els = (Array.isArray(elements) ? elements : [elements]).map(clean).filter(Boolean).join(' · ');
  return [`${clean(tool)} by Gershon.AI`, clean(client) || 'Gershon Consulting', clean(what), els].filter(Boolean).join(' - ');
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const etDay = (ms) => new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });

function campaignTable(rows) {
  if (!rows?.length) return '';
  const td = 'style="padding:4px 10px 4px 0"';
  return `<h3 style="margin:16px 0 4px">Campaign links (all time)</h3><table style="border-collapse:collapse;font-size:14px"><tr style="text-align:left;color:#555"><th ${td}>Campaign</th><th ${td}>Visits</th><th ${td}>Ran a test</th><th ${td}>Signed in</th><th>Saved a test</th></tr>${rows
    .map((c) => `<tr><td ${td}>${esc(c.src)}</td><td ${td}>${c.visit}</td><td ${td}>${c.report}</td><td ${td}>${c.signin}</td><td>${c.saved}</td></tr>`)
    .join('')}</table>`;
}

export function reportEmail(sum, sinceMs, nowMs, camps = []) {
  const a = etDay(sinceMs), b = etDay(nowMs);
  const range = a === b ? b : `${a} – ${b}`;
  const T = sum.totals, R = sum.recent;
  const line = (k, v) => `<tr><td style="padding:4px 12px 4px 0;color:#555">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`;
  const recentPeople = sum.people.filter((p) => p.isNew || p.testedRecently);
  const people = recentPeople.length
    ? `<table style="border-collapse:collapse;font-size:14px"><tr style="text-align:left;color:#555"><th style="padding:4px 10px 4px 0">Name</th><th style="padding:4px 10px 4px 0">Email</th><th style="padding:4px 10px 4px 0">Score</th><th style="padding:4px 10px 4px 0">Tests</th><th>New?</th></tr>${recentPeople
        .map((p) => `<tr><td style="padding:4px 10px 4px 0">${esc(p.name)}</td><td style="padding:4px 10px 4px 0">${esc(p.email)}</td><td style="padding:4px 10px 4px 0">${p.overall == null ? '—' : `${p.overall}% (${esc(p.grade)})`}</td><td style="padding:4px 10px 4px 0">${p.tests}</td><td>${p.isNew ? 'new' : ''}</td></tr>`)
        .join('')}</table>`
    : '<p style="color:#555">No tester who shared their result was active in this period.</p>';
  const html = `<div style="font-family:Arial,sans-serif;color:#111;max-width:640px">
<h2 style="color:#FE1B04;margin:0 0 4px">Gauge daily report</h2><p style="color:#555;margin:0 0 16px">${esc(range)} (last 24 hours)</p>
<h3 style="margin:16px 0 4px">Last 24 hours</h3><table>${line('New sign-ins', R.signedIn)}${line('People who ran a test', R.tested)}${line('Their average score', R.average == null ? '—' : R.average + '%')}</table>
<h3 style="margin:16px 0 4px">Testers who shared their result</h3>${people}
<p style="color:#555;font-size:13px">${R.tested - recentPeople.filter((p) => p.testedRecently).length > 0 ? `${R.tested - recentPeople.filter((p) => p.testedRecently).length} other tester(s) did not share their result and are only counted.` : ''}</p>
<h3 style="margin:16px 0 4px">All time</h3><table>${line('Signed in', T.signedIn)}${line('Graded', T.graded)}${line('Tests run', T.tests)}${line('Average score', T.average == null ? '—' : T.average + '%')}${line('Grades A/B/C/D/F', `${T.grades.A}/${T.grades.B}/${T.grades.C}/${T.grades.D}/${T.grades.F}`)}${line('Came through an invite', T.invited)}${line('Shared with Gershon', T.shared)}</table>
${campaignTable(camps)}
<p style="margin-top:20px"><a href="${SITE}/admin" style="background:#FE1B04;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Open the Gauge admin</a></p></div>`;
  // Internal report on Gershon's own Gauge operations -> CLIENT = Gershon Consulting.
  const subject = gaSubject('Gauge', 'Gershon Consulting', `Daily report ${range}`, [`${R.signedIn} new sign-in${R.signedIn === 1 ? '' : 's'}`, `${R.tested} tested`]);
  return { subject, html };
}

// POST /api/admin/daily — called once a day by the GitHub Actions schedule (no secret needed:
// it only ever mails the fixed internal address, at most once every 20 hours). A signed-in admin
// can add ?preview=1 (no send) or ?force=1 (send now).
async function adminDaily(request, env) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const kv = env.GAUGE_KV;
  if (!kv) return noStorage();
  const q = new URL(request.url).searchParams;
  const admin = isAdmin(await session(request, env), env);
  const now = Date.now();
  const last = Date.parse((await kv.get('daily:last')) || '') || 0;
  if (!(admin && q.get('force') === '1') && !(admin && q.get('preview') === '1') && last && now - last < 20 * 3600000) {
    return json({ sent: false, skipped: 'already_sent', last: new Date(last).toISOString() });
  }
  const since = now - 86400000;
  const mail = reportEmail(summarize(await allMembers(kv), since), since, now, await campaigns(kv));
  if (admin && q.get('preview') === '1') return json({ sent: false, preview: true, ...mail });
  if (!env.RESEND_API_KEY) return json({ sent: false, error: 'email_not_configured', subject: mail.subject });
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: REPORT_FROM, to: [env.REPORT_TO || REPORT_TO_DEFAULT], subject: mail.subject, html: mail.html }),
  });
  if (!r.ok) return json({ sent: false, error: 'send_failed', status: r.status }, 502);
  await kv.put('daily:last', new Date(now).toISOString());
  return json({ sent: true, subject: mail.subject, to: env.REPORT_TO || REPORT_TO_DEFAULT });
}

const forbiddenPage = (email) => new Response(`<!doctype html><meta charset="utf-8"><title>Gauge admin</title><link rel="stylesheet" href="/gauge.css"><main style="max-width:560px;margin:80px auto;font-family:sans-serif"><h1>Admin only</h1><p>You are signed in as ${esc(email || 'an account without an email')}, which is not a Gauge admin account.</p><p><a href="/app">Back to Gauge</a></p></main>`,
  { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

async function adminPage(request, env) {
  const s = await session(request, env);
  if (!s) return redirect('/api/auth/linkedin/start?next=/admin');
  if (!isAdmin(s, env)) return forbiddenPage(s.email);
  const res = await env.ASSETS.fetch(new Request(new URL('/admin', request.url), { headers: request.headers }));
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-store');
  out.headers.set('X-Robots-Tag', 'noindex');
  return out;
}

// Monthly report rendering stays in this self-contained Pages worker.
export function previousMonth(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
}
export function monthlyPeriod(month) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month || '')) return null;
  const [year, m] = month.split('-').map(Number);
  const start = Date.UTC(year, m - 1, 1), end = Date.UTC(year, m, 1);
  return { month, start, end, days: (end - start) / 86400000,
    label: new Date(start).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
}
const MONTHLY_GROUPS = { salesnav: ['inmail', 'savedAccounts', 'savedLeads', 'lists'], linkedin: ['invites', 'groups', 'find', 'engage'] };
const monthlyValue = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
export function monthlyScores(item) {
  const keys = { ...MONTHLY_GROUPS, global: Object.values(MONTHLY_GROUPS).flat() };
  return Object.fromEntries(Object.entries(keys).map(([key, ids]) => {
    const values = ids.map((id) => item?.levers?.[id]).filter(monthlyValue);
    return [key, { value: values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null, coverage: values.length, total: ids.length }];
  }));
}
const monthlyRatio = (used, limit) => Number.isFinite(used) && Number.isFinite(limit) && limit > 0 ? Math.round(used / limit * 1000) / 10 : null;
const monthlyColor = (v) => v == null ? '#777777' : v >= 70 ? '#16804a' : v < 40 ? '#d32f2f' : '#dd7900';
const monthlyFmt = (v) => v == null ? 'Not measured' : Number(v).toLocaleString('en-US');
const monthlyPct = (v) => v == null ? '—' : v + '%';

export function buildMonthlyReport(month, member, history = [], evaluation = null, snapshots = []) {
  const period = monthlyPeriod(month);
  if (!period) return null;
  const chronological = history.filter((it) => Number.isFinite(Date.parse(it.at))).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const readings = chronological.filter((it) => Date.parse(it.at) >= period.start && Date.parse(it.at) < period.end);
  const latest = readings.at(-1) || null;
  const before = chronological.filter((it) => Date.parse(it.at) < period.start).at(-1) || null;
  const scores = monthlyScores(latest), previous = monthlyScores(before);
  const versions = [...snapshots.map((s) => s.evaluation), evaluation].filter(Boolean);
  const matchingCredits = versions.map((v) => v.credits).filter((c) => c?.asOf?.slice(0, 7) === month).sort((a, b) => a.asOf.localeCompare(b.asOf));
  const credits = matchingCredits.at(-1) || {};
  const pages = versions.map((v) => v.page).filter((p) => p?.balanceAt?.slice(0, 7) === month).sort((a, b) => a.balanceAt.localeCompare(b.balanceAt));
  const page = pages.at(-1) || {};
  const ledger = evaluation?.page?.entries ?? versions.at(-1)?.page?.entries ?? [];
  const pageEntries = ledger.filter((e) => e.date?.slice(0, 7) === month);
  const pageSends = pageEntries.length ? pageEntries.reduce((sum, e) => sum + e.sent, 0) : null;
  const availableReading = readings.filter((it) => Number.isInteger(it.inmailAvailable)).at(-1);
  const available = credits.inmailAvailable ?? availableReading?.inmailAvailable ?? null;
  const rows = [
    { name: 'InMail · monthly spend', used: credits.inmailSpent ?? null, allowance: 50, available,
      percent: monthlyRatio(credits.inmailSpent, 50), note: '50 new/month; rollover and returns affect the balance.' },
    { name: 'Invitations · last weekly cycle', used: credits.invitesSent ?? null, allowance: credits.inviteAllowance ?? null, available: credits.invitesAvailable ?? null,
      percent: monthlyRatio(credits.invitesSent, credits.inviteAllowance), note: `Weekly snapshot${credits.asOf ? ' at ' + credits.asOf : ' not recorded'}. Monthly total sends are not measured.` },
    { name: 'Accepted connections · network', used: credits.connections ?? null, allowance: 30000, available: credits.connections == null ? null : 30000 - credits.connections,
      percent: monthlyRatio(credits.connections, 30000), note: 'Lifetime capacity occupied, not monthly invitations.' },
    { name: 'Company Page · monthly invites', used: pageSends, allowance: page.allowance ?? null, available: page.balance ?? null,
      percent: monthlyRatio(pageSends, page.allowance), lowerBound: pageEntries.length < period.days,
      note: `${pageEntries.length}/${period.days} days logged. Sends / initial allowance; balance observed${page.balanceAt ? ' ' + page.balanceAt : ': not recorded'}.` },
  ];
  const moves = [];
  if (!latest) moves.push('Run a sync: no saved readings were recorded in this month.');
  if (credits.inmailSpent != null && credits.inmailSpent < 35) moves.push(`Review InMail outreach: ${credits.inmailSpent} credits spent against the 50-credit monthly allocation. Prioritize relevant prospects.`);
  const names = { savedAccounts: 'Saved accounts', savedLeads: 'Saved leads', lists: 'Active lists', find: 'Prospect discovery', engage: 'Engagement', invites: 'Invitation activity', groups: 'Groups' };
  const deltas = Object.keys(names).filter((id) => monthlyValue(latest?.levers?.[id]) && monthlyValue(before?.levers?.[id]))
    .map((id) => ({ id, change: latest.levers[id] - before.levers[id] })).filter((r) => r.change < 0).sort((a, b) => a.change - b.change);
  for (const row of deltas) moves.push(`${names[row.id]} declined ${Math.abs(row.change)} points. Review the underlying activity and prospect relevance.`);
  if (pageEntries.length < period.days) moves.push(`Complete the Page invitation ledger: ${period.days - pageEntries.length} day(s) are unrecorded, so total sends are incomplete.`);
  if (!readings.length || period.end - Date.parse(latest?.at) > 7 * 86400000) moves.push('Sync weekly and near month-end so the next report has a recent closing reading.');
  if (moves.length < 3) moves.push('Review invitation acceptance, message replies and meetings alongside usage. These outcomes are not measured by the current extension.');
  return { ...period, name: String(member?.name || 'Gauge member').slice(0, 90), account: member?.email || '', readings: readings.length, latestAt: latest?.at || null, baselineAt: before?.at || null,
    scores, previous, pageProgress: rows[3].percent, pageDays: pageEntries.length, rows, moves: moves.slice(0, 3),
    trend: readings.map((it) => ({ at: it.at, value: monthlyScores(it).global.value })) };
}

export function monthlyReportHTML(model, web = false) {
  const { label, month } = model;
  const td = 'padding:8px 9px;border-bottom:1px solid #e3e3e3;text-align:left;vertical-align:top;';
  const diff = (v, before) => v == null || before == null ? 'No prior-month comparison' : `${v - before > 0 ? '+' : ''}${v - before} pts vs prior month-end`;
  const tiles = [['global', 'Global activity'], ['salesnav', 'Sales Navigator'], ['linkedin', 'LinkedIn profile']].map(([key, name]) => {
    const v = model.scores[key].value;
    return `<td style="padding:12px 10px;border-top:4px solid ${monthlyColor(v)};background:#f7f7f7;width:25%;vertical-align:top"><div style="font-size:13px;font-weight:bold">${name}</div><div style="font-size:30px;font-weight:bold;color:${monthlyColor(v)}">${monthlyPct(v)}</div><div style="font-size:12px">${diff(v, model.previous[key].value)}</div><div style="font-size:12px;color:#666;margin-top:4px">${model.scores[key].coverage}/${model.scores[key].total} signals</div></td>`;
  }).join('');
  const pageTile = `<td style="padding:12px 10px;border-top:4px solid #dd7900;background:#f7f7f7;width:25%;vertical-align:top"><div style="font-size:13px;font-weight:bold">Company Page</div><div style="font-size:30px;font-weight:bold;color:#a95600">${model.pageProgress == null ? '—' : (model.pageDays < model.days ? '≥' : '') + model.pageProgress + '%'}</div><div style="font-size:12px">Monthly invitation progress</div><div style="font-size:12px;color:#666;margin-top:4px">${model.pageDays}/${model.days} days logged</div></td>`;
  const creditRows = model.rows.map((row) => `<tr><th scope="row" style="${td}font-size:13px;font-weight:600;width:32%">${esc(row.name)}<div style="font-size:11px;font-weight:normal;color:#666;margin-top:4px">${esc(row.note)}</div></th><td style="${td}font-size:14px">${monthlyFmt(row.used)}</td><td style="${td}font-size:14px">${monthlyFmt(row.allowance)}</td><td style="${td}font-size:14px">${monthlyFmt(row.available)}</td><td style="${td}font-size:16px;font-weight:bold">${row.percent == null ? '—' : (row.lowerBound ? '≥' : '') + row.percent + '%'}</td></tr>`).join('');
  const trend = model.trend.filter((pt) => pt.value != null);
  const trendText = trend.length > 1 ? `Global activity: ${monthlyPct(trend[0].value)} at the first sync → ${monthlyPct(trend.at(-1).value)} at the last sync (${trend.length} readings).` : 'At least two readings are needed to show a within-month trend.';
  const report = `<main class="report-sheet" style="font-family:Arial,sans-serif;color:#242424;max-width:760px;margin:0 auto;background:#fff;padding:24px"><header style="border-bottom:2px solid #ddd;padding-bottom:12px;margin-bottom:16px"><div style="font-size:13px;font-weight:bold;color:#555">GAUGE BY GERSHON.AI · MONTHLY USAGE REPORT</div><h1 style="font-size:27px;margin:7px 0">${esc(label)}</h1><div style="font-size:16px">${esc(model.name)}</div><div style="font-size:12px;color:#666;margin-top:5px">${model.readings} saved sync(s) · closing reading ${model.latestAt ? esc(model.latestAt.slice(0, 10)) : 'not available'} · calendar month (UTC)</div></header>
<table role="presentation" style="width:100%;border-spacing:5px;border-collapse:separate"><tr>${tiles}${pageTile}</tr></table>
<p style="font-size:13px;margin:12px 0;color:#555">${esc(trendText)} Global averages the available Sales Navigator/profile signals; Page progress is separate. Red: low; orange: review; green: at reference.</p>
<h2 style="font-size:17px;margin:18px 0 7px">Allowances, usage and available balance</h2><table style="border-collapse:collapse;width:100%"><thead><tr style="font-size:12px;color:#555"><th style="${td}">Measure</th><th style="${td}">Used</th><th style="${td}">Allowance</th><th style="${td}">Available</th><th style="${td}">% used</th></tr></thead><tbody>${creditRows}</tbody></table>
<h2 style="font-size:17px;margin:18px 0 7px">Three priorities for the coming month</h2><ol style="padding-left:21px;margin:0;font-size:14px;line-height:1.45">${model.moves.map((move) => `<li style="margin:5px 0">${esc(move)}</li>`).join('')}</ol>
<footer style="border-top:1px solid #ddd;margin-top:16px;padding-top:10px;font-size:11px;line-height:1.4;color:#666">Activity percentages are not sales ROI. Missing measurements stay unknown. InMail credit returns and rollover mean balance is not 50 minus spend. Page sends are gross recorded invitations, not net credits consumed. Personal invitation counts do not establish acceptance or monthly sends.<br><a href="${SITE}/monthly-report?month=${month}" style="color:#444">Open printable report</a> · <a href="${SITE}/app#settings" style="color:#444">Email preferences</a> · <a href="${SITE}/privacy" style="color:#444">Privacy</a></footer></main>`;
  if (!web) return `<html lang="en"><head><meta charset="utf-8"><title>${esc(label)} · Gauge monthly report</title></head><body style="margin:0;background:#fff">${report}</body></html>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(label)} · Gauge monthly report</title><link rel="icon" href="/favicon.ico"><style>*{box-sizing:border-box}body{margin:0;background:#eee}.report-sheet{box-shadow:0 3px 20px #0001}.controls{max-width:760px;margin:16px auto;display:flex;align-items:center;justify-content:space-between;gap:12px;font:14px Arial;padding:0 12px}.controls form{display:flex;gap:8px;align-items:center}.controls button,.controls input{font:inherit;padding:9px;border:1px solid #bbb;background:#fff;border-radius:6px;cursor:pointer}@page{size:A4;margin:10mm}@media print{body{background:#fff}.controls{display:none}.report-sheet{padding:0!important;max-width:none!important;box-shadow:none}a{color:inherit;text-decoration:none}table,li{break-inside:avoid}}</style><script src="/monthly-report.js" defer></script></head><body><nav class="controls" aria-label="Report controls"><a href="/app">Dashboard</a><form><label>Month <input type="month" name="month" value="${month}" required></label><button type="submit">View</button></form><button id="print-report" type="button">Print / save PDF</button></nav>${report}</body></html>`;
}

async function memberMonthlyModel(kv, id, month, member) {
  const prior = previousMonth(new Date(month + '-01T00:00:00Z'));
  const [history, evaluation, snapshots, archive, priorArchive] = await Promise.all([getJson(kv, `hist:${id}`), getJson(kv, `evaluation:${id}`), getJson(kv, `evalhist:${id}`), getJson(kv, `monthhist:${id}:${month}`), getJson(kv, `monthhist:${id}:${prior}`)]);
  const merged = [...(history || []), ...(archive?.items || []), archive?.first, priorArchive?.items?.at(-1)].filter(Boolean);
  const unique = [...new Map(merged.map((item) => [item.at, item])).values()];
  const model = buildMonthlyReport(month, member, unique, evaluation, snapshots || []);
  if (archive?.count) model.readings = archive.count;
  return model;
}

export function buildMonthlyAdminReport(month, members, reports, prior = null) {
  const period = monthlyPeriod(month);
  const keys = ['global', 'salesnav', 'linkedin'];
  const scores = Object.fromEntries(keys.map((key) => {
    const values = reports.map((r) => r.scores[key].value).filter((v) => v != null);
    const pairs = reports.filter((r) => r.scores[key].value != null && r.previous[key].value != null);
    const sum = values.reduce((a, b) => a + b, 0) + (prior?.scores[key].sum || 0);
    const measured = values.length + (prior?.scores[key].measured || 0);
    return [key, { sum, value: measured ? Math.round(sum / measured) : null,
      measured, up: pairs.filter((r) => r.scores[key].value > r.previous[key].value).length + (prior?.scores[key].up || 0),
      down: pairs.filter((r) => r.scores[key].value < r.previous[key].value).length + (prior?.scores[key].down || 0) }];
  }));
  const active = reports.filter((r) => r.readings > 0).length + (prior?.active || 0);
  const low = reports.filter((r) => r.scores.global.value != null && r.scores.global.value < 40).length + (prior?.low || 0);
  const readiness = [
    ['Monthly InMail spend recorded', reports.filter((r) => r.rows[0].used != null).length],
    ['Invitation cycle allowance recorded', reports.filter((r) => r.rows[1].allowance != null).length],
    ['Accepted connection count recorded', reports.filter((r) => r.rows[2].used != null).length],
    ['Company Page invitation ledger present', reports.filter((r) => r.rows[3].used != null).length],
  ].map(([label, count], i) => [label, count + (prior?.readiness[i][1] || 0)]);
  const total = members.length + (prior?.total || 0);
  return { ...period, kind: 'admin', name: 'Gershon Consulting', scores, active, low, total,
    newUsers: members.filter((m) => Date.parse(m.createdAt) >= period.start && Date.parse(m.createdAt) < period.end).length + (prior?.newUsers || 0),
    optedIn: members.filter((m) => m.monthlyReports === true).length + (prior?.optedIn || 0), readiness,
    moves: [`${total - active} account(s) have no saved sync in this month. Encourage a month-end reading before interpreting adoption.`,
      `${low} measured account(s) are below 40% global activity. Review feature use and prospect relevance.`,
      'Improve credit data coverage before drawing conclusions about wasted capacity. Acceptance, replies and pipeline remain unmeasured.'] };
}

// Small self-contained vector PDF writer. Standard PDF fonts keep the production worker
// dependency-free and direct-upload compatible. English labels are ASCII; for names outside
// the font's supported alphabet, the verified account email identifies the personal report.
export function monthlyReportPDF(model) {
  const W = 595.28, H = 841.89, margin = 38, width = W - margin * 2;
  const ops = [];
  const ascii = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[–—]/g, '-').replace(/→/g, 'to').replace(/≥/g, '>=').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/·/g, '-');
  const literal = (s) => ascii(s).replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, '\\$&');
  const color = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const measure = (s, size) => [...ascii(s)].reduce((sum, c) => sum + (/[ilI.,:;'!|]/.test(c) ? .25 : /[MW@%]/.test(c) ? .88 : c === ' ' ? .28 : /[A-Z0-9]/.test(c) ? .6 : .52), 0) * size;
  const wrap = (s, size, max) => {
    const out = []; let line = '';
    for (const word of ascii(s).split(/\s+/)) {
      if (line && measure(line + ' ' + word, size) > max) { out.push(line); line = ''; }
      if (measure(word, size) > max) {
        for (const letter of word) { if (measure(line + letter, size) > max) { out.push(line); line = ''; } line += letter; }
      } else line += (line ? ' ' : '') + word;
    }
    if (line) out.push(line); return out;
  };
  const txt = (s, x, y, size = 10, bold = false, hex = '#242424') => ops.push(`BT /${bold ? 'B' : 'R'} ${size} Tf ${color(hex)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${literal(s)}) Tj ET`);
  const rect = (x, y, w, h, hex) => ops.push(`${color(hex)} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  const rule = (y) => rect(margin, y, width, .7, '#dddddd');
  const paragraph = (s, x, y, size = 10, max = width, leading = 13, bold = false, hex = '#555555') => {
    for (const line of wrap(s, size, max)) { txt(line, x, y, size, bold, hex); y -= leading; }
    return y;
  };
  let y = H - margin;
  txt('GAUGE BY GERSHON.AI - MONTHLY USAGE REPORT', margin, y, 10, true, '#555555'); y -= 30;
  txt(model.label, margin, y, 25, true); y -= 22;
  const identity = /[^\x20-\x7e]/.test(ascii(model.name)) ? model.account || 'Your signed-in Gauge account' : model.name;
  y = paragraph(identity, margin, y, 12, width, 15, true); y -= 4;
  txt(model.kind === 'admin' ? 'ADMIN SUMMARY - anonymous aggregate data' : `${model.readings} saved sync(s) - closing reading ${model.latestAt?.slice(0, 10) || 'not available'} - calendar month (UTC)`, margin, y, 8.5, false, '#666666');
  y -= 12; rule(y); y -= 20;
  const gap = 7, tileW = (width - gap * 3) / 4, tileH = 77;
  const tiles = model.kind === 'admin'
    ? [['Active accounts', String(model.active), `${model.total} registered`, null], ['Global average', monthlyPct(model.scores.global.value), `${model.scores.global.measured} measured`, model.scores.global.value], ['Sales Navigator', monthlyPct(model.scores.salesnav.value), `${model.scores.salesnav.measured} measured`, model.scores.salesnav.value], ['LinkedIn profile', monthlyPct(model.scores.linkedin.value), `${model.scores.linkedin.measured} measured`, model.scores.linkedin.value]]
    : [['Global activity', monthlyPct(model.scores.global.value), `${model.scores.global.coverage}/${model.scores.global.total} signals`, model.scores.global.value], ['Sales Navigator', monthlyPct(model.scores.salesnav.value), `${model.scores.salesnav.coverage}/${model.scores.salesnav.total} signals`, model.scores.salesnav.value], ['LinkedIn profile', monthlyPct(model.scores.linkedin.value), `${model.scores.linkedin.coverage}/${model.scores.linkedin.total} signals`, model.scores.linkedin.value], ['Company Page', model.pageProgress == null ? 'Not read' : (model.pageDays < model.days ? '>=' : '') + model.pageProgress + '%', `${model.pageDays}/${model.days} days logged`, null]];
  tiles.forEach(([title, value, note, score], i) => {
    const x = margin + i * (tileW + gap), tone = i === 3 && model.kind !== 'admin' ? '#dd7900' : monthlyColor(score);
    rect(x, y - tileH, tileW, tileH, '#f5f5f5'); rect(x, y - 3, tileW, 3, tone);
    txt(title, x + 9, y - 18, 9, true); txt(value, x + 9, y - 45, value.length > 7 ? 19 : 24, true, tone); txt(note, x + 9, y - 63, 8.5, false, '#666666');
  });
  y -= tileH + 19;
  if (model.kind === 'admin') {
    y = paragraph(`${model.newUsers} new account(s) this month. ${model.optedIn} account(s) currently opted into personal monthly emails. Only accounts with a reading in the month enter the averages.`, margin, y, 10); y -= 12;
    txt('Platform activity and movement', margin, y, 13, true); y -= 18;
    const xs = [margin + 7, margin + 222, margin + 290, margin + 370, margin + 450];
    ['Platform', 'Average', 'Measured', 'Increasing', 'Decreasing'].forEach((s, i) => txt(s, xs[i], y, 8.5, true)); y -= 10; rule(y);
    for (const [key, title] of [['global', 'Global activity'], ['salesnav', 'Sales Navigator'], ['linkedin', 'LinkedIn profile']]) {
      const s = model.scores[key]; y -= 25;
      [title, monthlyPct(s.value), s.measured, s.up, s.down].forEach((v, i) => txt(v, xs[i], y, 10, i === 1, i === 1 ? monthlyColor(s.value) : '#242424')); y -= 12; rule(y);
    }
    y -= 28; txt('Data readiness', margin, y, 13, true); y -= 19;
    for (const [label, count] of model.readiness) { txt(label, margin + 7, y, 10); txt(`${count} / ${model.total} accounts`, margin + 370, y, 10, true); y -= 20; }
  } else {
    const trend = model.trend.filter((pt) => pt.value != null);
    y = paragraph(trend.length > 1 ? `Global activity: ${monthlyPct(trend[0].value)} at first sync to ${monthlyPct(trend.at(-1).value)} at last sync. Changes below compare the last reading with the previous month's closing reading.` : 'More saved readings are needed to assess changes within the month.', margin, y, 9.5); y -= 10;
    const changes = ['global', 'salesnav', 'linkedin'].map((key) => { const a = model.scores[key].value, b = model.previous[key].value; return `${key === 'global' ? 'Global' : key === 'salesnav' ? 'Sales Navigator' : 'LinkedIn'}: ${a == null || b == null ? 'no comparison' : (a - b > 0 ? '+' : '') + (a - b) + ' pts'}`; }).join('   |   ');
    txt(changes, margin, y, 9, true); y -= 25;
    txt('Allowances, usage and available balance', margin, y, 13, true); y -= 20;
    const xs = [margin + 6, margin + 235, margin + 297, margin + 372, margin + 448];
    ['Measure / basis', 'Used', 'Allowance', 'Available', '% used'].forEach((s, i) => txt(s, xs[i], y, 8.5, true)); y -= 11; rule(y);
    for (const row of model.rows) {
      y -= 17; paragraph(row.name, xs[0], y, 9.5, 217, 12, true);
      [monthlyFmt(row.used), monthlyFmt(row.allowance), monthlyFmt(row.available), row.percent == null ? 'Not read' : (row.lowerBound ? '>=' : '') + row.percent + '%'].forEach((s, i) => {
        paragraph(s === 'Not measured' ? 'Not read' : s, xs[i + 1], y, 9.5, i === 3 ? 65 : 59, 11, i === 3);
      });
      const noteBottom = paragraph(row.note, xs[0], y - 15, 8, 215, 10, false, '#666666'); y = Math.min(y - 37, noteBottom - 3); rule(y);
    }
  }
  y -= 25; txt('Three priorities for the coming month', margin, y, 13, true); y -= 19;
  model.moves.slice(0, 3).forEach((move, i) => { y = paragraph(`${i + 1}. ${move}`, margin, y, 10, width, 13); y -= 7; });
  y -= 3; rule(y); y -= 14;
  y = paragraph(model.kind === 'admin'
    ? 'Anonymous totals only. Movement counts compare matched users with readings in both periods. No names, email addresses or private individual credit balances are included.'
    : 'Activity is not sales ROI. Missing values remain unknown. InMail rollover and returns mean available balance is not 50 minus spend. Page sends are gross logged invitations; weekly invitation snapshots are not monthly send totals.', margin, y, 8, width, 10);
  txt(`${SITE}/${model.kind === 'admin' ? 'monthly-admin-report' : 'monthly-report'}?month=${model.month}`, margin, y - 5, 8, false, '#666666');
  if (y < 35) throw new Error('monthly_report_exceeds_one_page');
  const stream = ops.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /R 5 0 R /B 6 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

export function monthlyAdminHTML(model) {
  const td = 'padding:9px;border-bottom:1px solid #ddd;text-align:left;';
  const rows = [['global', 'Global activity'], ['salesnav', 'Sales Navigator'], ['linkedin', 'LinkedIn profile']].map(([key, title]) => {
    const s = model.scores[key];
    return `<tr><th scope="row" style="${td}">${title}</th><td style="${td}color:${monthlyColor(s.value)};font-weight:bold">${monthlyPct(s.value)}</td><td style="${td}">${s.measured}</td><td style="${td}">${s.up}</td><td style="${td}">${s.down}</td></tr>`;
  }).join('');
  return `<html lang="en"><head><meta charset="utf-8"><title>Gauge admin summary ${esc(model.label)}</title></head><body style="font:16px Arial,sans-serif;color:#242424"><main style="max-width:720px;margin:0 auto;padding:24px"><div style="font-size:13px;font-weight:bold;color:#555">GAUGE BY GERSHON.AI · ADMIN SUMMARY</div><h1 style="font-size:28px">${esc(model.label)}</h1><p>${model.active} active / ${model.total} registered accounts · ${model.newUsers} new · ${model.optedIn} opted into personal reports.</p><h2 style="font-size:20px">Platform activity and movement</h2><table style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr><th style="${td}">Platform</th><th style="${td}">Average</th><th style="${td}">Measured</th><th style="${td}">Increasing</th><th style="${td}">Decreasing</th></tr></thead><tbody>${rows}</tbody></table><h2 style="font-size:20px">Data readiness</h2><table style="border-collapse:collapse;width:100%;font-size:14px">${model.readiness.map(([label, count]) => `<tr><th scope="row" style="${td}">${esc(label)}</th><td style="${td}">${count} / ${model.total} accounts</td></tr>`).join('')}</table><h2 style="font-size:20px">Three priorities</h2><ol style="font-size:14px;line-height:1.5">${model.moves.map((move) => `<li>${esc(move)}</li>`).join('')}</ol><p style="font-size:12px;color:#666">Anonymous aggregate data only. Averages use measured accounts; movement counts compare matched users with readings in both periods. No individual names, emails or private credit balances appear.</p><a href="${SITE}/monthly-admin-report?month=${model.month}">Open admin PDF</a> · <a href="${SITE}/privacy">Privacy</a></main></body></html>`;
}

async function deliverMonthlyJob(kv, key, job, env, now, idempotencyKey) {
  if (job.status === 'sent') return { ok: true, skipped: true };
  if (job.firstAttempt && now.getTime() - Date.parse(job.firstAttempt) >= 23 * 3600000) return { error: 'monthly_delivery_needs_review', status: 409 };
  job.firstAttempt ||= now.toISOString(); job.status = 'sending';
  await putJson(kv, key, job);
  let result;
  try {
    result = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ from: job.from, to: [job.to], subject: job.subject, html: job.html, text: job.text,
        attachments: [{ filename: job.filename, content: job.pdf }] }),
    });
  } catch { return { error: 'monthly_send_uncertain', status: 502 }; }
  if (!result.ok) return { error: 'monthly_send_failed', providerStatus: result.status, status: 502 };
  const receipt = await result.json().catch(() => ({}));
  job.status = 'sent'; job.sentAt = now.toISOString(); job.messageId = typeof receipt.id === 'string' ? receipt.id : null;
  await putJson(kv, key, job);
  return { ok: true };
}
const monthlyPdfBase64 = (model) => btoa(new TextDecoder().decode(monthlyReportPDF(model)));
async function monthlyPage(request, env) {
  if (request.method !== 'GET') return new Response('Method not allowed.', { status: 405 });
  const requested = new URL(request.url).searchParams.get('month');
  const admin = new URL(request.url).pathname.startsWith('/monthly-admin-report');
  const s = await session(request, env);
  if (!s) return redirect('/api/auth/linkedin/start?next=' + (admin ? '/monthly-admin-report' : '/monthly-report'), monthlyPeriod(requested) && requested <= previousMonth() ? [setCookie('gauge_report_month', requested, 600)] : []);
  if (admin && !isAdmin(s, env)) return new Response('Admin only.', { status: 403 });
  if (!env.GAUGE_KV) return new Response('Report storage is not configured.', { status: 503 });
  const month = requested || cookies(request).gauge_report_month || previousMonth();
  if (!monthlyPeriod(month) || month > previousMonth()) return new Response('Choose a completed calendar month.', { status: 400 });
  let model;
  if (admin) {
    const finished = await getJson(env.GAUGE_KV, `monthly-admin:${month}`);
    if (finished?.model) model = finished.model;
    else {
      const members = await allMembers(env.GAUGE_KV);
      const reports = await Promise.all(members.map((m) => memberMonthlyModel(env.GAUGE_KV, m.id, month, m)));
      model = buildMonthlyAdminReport(month, members, reports);
    }
  } else model = await memberMonthlyModel(env.GAUGE_KV, s.sub, month, s);
  if (admin || new URL(request.url).pathname.endsWith('.pdf')) return new Response(monthlyReportPDF(model), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="Gauge-${admin ? 'admin-' : ''}${month}.pdf"`, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  return new Response(monthlyReportHTML(model, true), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Set-Cookie': setCookie('gauge_report_month', '', 0) } });
}

// Scheduler endpoint: fixed previous-month template, only opted-in members' own verified
// sign-in addresses, bounded batches, and no caller-controlled recipient or message.
// Enable MONTHLY_REPORTS_ENABLED only after the scheduled sender is configured.
export async function monthlyDispatch(request, env, now = new Date()) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (env.MONTHLY_REPORTS_ENABLED !== 'true') return json({ sent: false, skipped: 'monthly_reports_disabled' });
  if (!env.GAUGE_KV) return json({ error: 'storage_not_configured' }, 503);
  if (!env.RESEND_API_KEY) return json({ error: 'email_not_configured' }, 503);
  // The first is the normal send date; subsequent days are bounded retry opportunities.
  if (now.getUTCDate() > 7) return json({ sent: false, skipped: 'outside_monthly_send_window' });
  const kv = env.GAUGE_KV, month = previousMonth(now), stateKey = `monthly-dispatch:${month}`;
  const dispatch = (await getJson(kv, stateKey)) || {};
  if (dispatch.complete) return json({ sent: 0, pending: false, skipped: 'already_completed', month });
  const page = dispatch.usersComplete ? { keys: [], list_complete: true } : await kv.list({ prefix: 'member:', cursor: dispatch.cursor, limit: 5 });
  let sent = 0, skipped = 0;
  const batchMembers = [], batchReports = [];
  for (const key of page.keys) {
    const member = await getJson(kv, key.name);
    if (!member) { skipped++; continue; }
    const id = key.name.slice('member:'.length), jobKey = `monthly:${id}:${month}`;
    let job = await getJson(kv, jobKey);
    const model = job?.model || await memberMonthlyModel(kv, id, month, member);
    batchMembers.push(member); batchReports.push(model);
    if (!member.monthlyReports || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(member.email || '')) { skipped++; continue; }
    if (job?.status === 'sent') { skipped++; continue; }
    if (!job) {
      const subject = gaSubject('Gauge', member.name || 'Your account', `Monthly usage report ${model.label}`, [`Global ${monthlyPct(model.scores.global.value)}`]);
      const text = `${model.label} · Gauge monthly usage report\nGlobal ${monthlyPct(model.scores.global.value)} · Sales Navigator ${monthlyPct(model.scores.salesnav.value)} · LinkedIn profile ${monthlyPct(model.scores.linkedin.value)}\n${model.moves.join('\n')}\nPrivate printable report: ${SITE}/monthly-report?month=${month}\nEmail preferences: ${SITE}/app#settings`;
      job = { status: 'queued', from: 'Gauge by Gershon.AI <gauge@gershon.ai>', to: member.email, subject, html: monthlyReportHTML(model), text, model,
        pdf: monthlyPdfBase64(model), filename: `Gauge-usage-${month}.pdf` };
    }
    // Keep retries inside the email provider's 24-hour deduplication window. An uncertain
    // result beyond that window needs review instead of risking a second copy.
    if (job.to !== member.email) {
      return json({ error: 'monthly_delivery_needs_review', sent, pending: true, month }, 409);
    }
    const delivery = await deliverMonthlyJob(kv, jobKey, job, env, now, `gauge-monthly-${id}-${month}`);
    if (!delivery.ok) return json({ ...delivery, sent, pending: true, month }, delivery.status);
    sent++;
    if (sent < page.keys.length) await new Promise((resolve) => setTimeout(resolve, 600));
  }
  const complete = page.list_complete || !page.cursor;
  const aggregate = batchMembers.length ? buildMonthlyAdminReport(month, batchMembers, batchReports, dispatch.aggregate) : dispatch.aggregate || buildMonthlyAdminReport(month, [], []);
  const next = { cursor: complete ? null : page.cursor, usersComplete: complete, aggregate, complete: false, updatedAt: now.toISOString() };
  await putJson(kv, stateKey, next);
  if (!complete) return json({ month, sent, skipped, pending: true });
  const adminKey = `monthly-admin:${month}`;
  let adminJob = await getJson(kv, adminKey);
  if (!adminJob) adminJob = { status: 'queued', from: REPORT_FROM, to: env.REPORT_TO || REPORT_TO_DEFAULT, model: aggregate,
    subject: gaSubject('Gauge', 'Gershon Consulting', `Monthly admin summary ${aggregate.label}`, [`${aggregate.active} active accounts`, `Global ${monthlyPct(aggregate.scores.global.value)}`]),
    html: monthlyAdminHTML(aggregate), text: `${aggregate.label}: ${aggregate.active} active / ${aggregate.total} accounts. Global average ${monthlyPct(aggregate.scores.global.value)}. Anonymous aggregate data only.`,
    pdf: monthlyPdfBase64(aggregate), filename: `Gauge-admin-${month}.pdf` };
  if (sent) await new Promise((resolve) => setTimeout(resolve, 600));
  const adminDelivery = await deliverMonthlyJob(kv, adminKey, adminJob, env, now, `gauge-monthly-admin-${month}`);
  if (!adminDelivery.ok) return json({ ...adminDelivery, sent, pending: true, month }, adminDelivery.status);
  await putJson(kv, stateKey, { ...next, complete: true });
  return json({ month, sent, skipped, adminSent: !adminDelivery.skipped, pending: false });
}

// Keep equal to extension/manifest.json "version" (a test enforces it).
export const APP_VERSION = '0.7.0';
export const DASHBOARD_VERSION = '1.0.0';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (p === '/api/health') {
      const c = await cfg(env);
      return json({ ok: true, app: 'gauge', version: APP_VERSION, dashboardVersion: DASHBOARD_VERSION, monthlyReportsReady: env.MONTHLY_REPORTS_ENABLED === 'true' && !!env.RESEND_API_KEY, linkedinSecretSet: !!c.clientSecret, sessionKeyReady: !!c.sessionSecret });
    }
    if (p === '/api/auth/linkedin/start') return start(request, env);
    if (p === '/api/auth/linkedin/callback') return callback(request, env);
    if (p === '/api/me') {
      const s = await readSession(cookies(request)[SESSION_COOKIE], (await cfg(env)).sessionSecret);
      if (!s) return json({ signedIn: false }, 401);
      return json({ signedIn: true, name: s.name, picture: s.picture, email: s.email });
    }
    if (p === '/api/grade') return saveGrade(request, env);
    if (p === '/api/evaluation') return evaluation(request, env);
    if (p === '/api/history') return history(request, env);
    if (p === '/api/settings') return settings(request, env);
    if (p === '/api/invite') return invite(request, env);
    if (p === '/api/compare') return compare(request, env);
    if (p === '/api/delete-me') return deleteMe(request, env);
    if (p === '/api/event') return campaignEvent(request, env);
    if (p === '/api/auth/logout') {
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
      return json({ ok: true }, 200, { 'Set-Cookie': setCookie(SESSION_COOKIE, '', 0) });
    }
    if (p === '/api/admin/summary') return adminSummary(request, env);
    if (p === '/api/admin/member') return adminMember(request, env);
    if (p === '/api/admin/daily') return adminDaily(request, env);
    if (p === '/api/reports/monthly/send') return monthlyDispatch(request, env);
    if (['/monthly-report', '/monthly-report.pdf', '/monthly-admin-report'].includes(p)) return monthlyPage(request, env);
    if (p.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    if (p === '/admin' || p === '/admin/' || p === '/admin.html') return adminPage(request, env);
    if (p === '/' && request.method === 'GET') return landing(request, env);
    return env.ASSETS.fetch(request);
  },
};
