import { fromLevers } from './score.js';
import { trendChart, barChart } from './charts.js';
import { weeklyInvites } from './game.js';
import { emptyEvaluation, comparisonReading, invitationVerdict, pageTotals, dateKey, PAGE_HELP } from './evaluation.js';
import { analyticsWorkbench, pageActivityGraph } from './analytics.js';
import { creditsPanel } from './credits.js';
import { scoreTone, scoreColor } from './status-colors.js';

const node = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const add = (n, ...children) => { n.append(...children.filter(Boolean)); return n; };
const p = (text) => node('p', 'muted', text);
const panel = (title, text, ...children) => add(node('section', 'card'), node('h2', null, title), text && p(text), ...children);
const button = (text, fn, cls = 'btn line small') => {
  const b = node('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b;
};
const link = (text, href) => { const a = node('a', 'source-link', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };
const number = (value, label, sub) => add(node('div', 'metric'), node('span', 'metric-label', label), node('strong', null, value ?? '—'), sub && node('span', 'metric-note', sub));
const delta = (value, before) => value == null || before == null ? 'No comparison' : value === before ? 'Unchanged' : `${value > before ? '+' : ''}${value - before} pts`;
const date = (s) => new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const EXPLAIN = {
  inmail: ['Credit balance proxy', 'This estimates credit use against the legacy 50-credit model. Rollover and returned credits mean it cannot measure messages sent or replies.', 'Review remaining credits and message quality. A lower balance alone does not prove better selling.'],
  invites: ['Recent pending requests / 100', 'The legacy index compares pending requests under 7 days old with a 100/week example pace. It excludes accepted requests and is not your LinkedIn allowance.', 'Use the invitation evaluation below to compare with your own plan.'],
  savedAccounts: ['Saved accounts / 10,000', 'Measures how full the saved account capacity is. A focused account list can be effective even when this percentage is low.', 'Check coverage of your target companies and act on relevant account alerts.'],
  savedLeads: ['Saved leads / 10,000', 'Measures saved lead volume, without assessing fit, duplicates or engagement.', 'Save relevant decision-makers and review job changes. Judge quality before adding volume.'],
  groups: ['Groups joined / 100', 'Membership count does not measure participation, audience relevance or conversations.', 'Choose groups where buyers participate; review contribution and replies.'],
  find: ['SSI finding people / 25', 'LinkedIn’s SSI subscore is an indirect signal of prospect discovery, not a count of searches or qualified leads.', 'Review saved searches and whether the new prospects match your ideal customer.'],
  engage: ['SSI engaging with insights / 25', 'LinkedIn’s SSI subscore is an engagement signal. It does not tell us the number or quality of comments or replies.', 'Engage with relevant insights, then check whether it starts useful conversations.'],
  lists: ['Lists updated in 30 days / all lists', 'An updated list indicates activity; it does not prove follow-up or a meeting.', 'Review stale lists, remove irrelevant leads and plan the next conversation.'],
  pageVisitors: ['Unverified visitor proxy', 'The legacy model divides personal invitations × 4 by company Page visitors. These are different audiences; this does not measure visitor follow-up or Page invitations.', 'Use the separate company Page tracker. Visitor conversion needs matched follow-up data.'],
};

export function dashboardOverview(items, response, api) {
  const root = node('div', 'overview');
  let saved = response.ok ? response.body.evaluation || emptyEvaluation() : emptyEvaluation();
  let period = 'previous', filter = 'all', sort = 'attention', saving = false;
  const latest = items[0];
  const r = fromLevers(latest?.levers);
  const head = add(node('div', 'overview-heading'), add(node('div'), node('span', 'eyebrow', 'SALES NAVIGATOR · ACTIVITY & EFFECTIVENESS'), node('h2', null, 'Know what to improve next.'), p('Track your habits. Understand the signals. Turn the gaps into action.')));
  const controls = node('label', 'field');
  controls.append(node('span', null, 'Compare with'));
  const select = node('select');
  for (const [value, text] of [['previous', 'Previous sync'], ['7', '7 days ago'], ['30', '30 days ago']]) {
    const o = node('option', null, text); o.value = value; select.append(o);
  }
  controls.append(select); head.append(controls); root.append(head);
  const notice = node('p', 'status'); notice.setAttribute('role', 'status'); notice.hidden = true; root.append(notice);
  const dynamic = node('div', 'overview'); root.append(dynamic);
  const pageHolder = node('div');

  async function persist(next, status, b) {
    if (saving) return;
    saving = true;
    for (const control of root.querySelectorAll('button[type="submit"]')) control.disabled = true;
    b.disabled = true; status.textContent = 'Saving…';
    try {
      const result = await api('/api/evaluation', { method: 'POST', body: JSON.stringify(next) });
      if (!result.ok || !result.body.evaluation) throw new Error();
      saved = result.body.evaluation;
      notice.textContent = 'Saved to your Gauge account.'; notice.hidden = false;
      render(); renderPage();
    } catch { status.textContent = 'Could not save. Your changes are still in the form. Please try again.'; }
    finally {
      saving = false; b.disabled = false;
      for (const control of root.querySelectorAll('button[type="submit"]')) control.disabled = false;
    }
  }

  function render() {
    const before = comparisonReading(items, period);
    const context = before ? `Comparing ${date(latest.at)} with ${date(before.at)}. ${period !== 'previous' && Date.parse(before.at) > Date.parse(latest.at) - Number(period) * 86400000 ? 'Requested history is not available; using the oldest saved sync.' : 'Changes are between these snapshots.'}` : 'Two saved syncs are needed to show changes. No trend is inferred from a single reading.';
    const insight = panel('What are we evaluating?', 'The index describes activity and feature adoption. It is not a measure of revenue, ROI or sales effectiveness.',
      add(node('div', 'evaluation-columns'),
        add(node('div'), node('h3', null, 'Keep doing'), p('Consistent prospect research, relevant saved leads and maintained lists. Review the signals marked “At reference”.')),
        add(node('div'), node('h3', null, 'Investigate'), p('Declining activity, stale lists and a pace above or below your own invitation plan. Each signal explains its limits.')),
        add(node('div'), node('h3', null, 'Still unmeasured'), p('Invitation acceptance, message reply rate, meetings and pipeline. Higher activity cannot establish whether targeting works.'))),
      add(node('details', 'methodology'), node('summary', null, 'How to read the score and reference levels'), p('The legacy index averages the available lever percentages. Its 50-credit InMail model, 100/week invitation pace, 10,000 saved-item denominators and reference thresholds are Gauge assumptions, not verified account entitlements or recommended sending limits. The visitor proxy is retained for historical compatibility and should not be used to judge Page outreach.')));
    const explorer = analyticsWorkbench(items, r.levers, saved.page, pageTotals(saved.page.entries), () => pageHolder.scrollIntoView({ behavior: 'smooth', block: 'start' }), before);
    const top = add(node('div', 'dashboard-two'), invitation(), insight);
    const ability = panel('Every capability, with an explanation', context);
    const toolbar = node('div', 'cardhead');
    const filters = node('div', 'tabs');
    for (const [key, label] of [['all', 'All signals'], ['attention', 'Review'], ['up', 'Increasing'], ['down', 'Decreasing'], ['missing', 'Not measured']]) {
      const b = button(label, () => { filter = key; render(); }, 'tab' + (filter === key ? ' on' : '')); b.setAttribute('aria-pressed', String(filter === key)); filters.append(b);
    }
    const sortLabel = node('label', 'field'); sortLabel.append(node('span', null, 'Sort signals'));
    const order = node('select');
    for (const [value, text] of [['attention', 'Needs attention first'], ['change', 'Largest change'], ['name', 'Name']]) {
      const o = node('option', null, text); o.value = value; order.append(o);
    }
    order.value = sort; order.addEventListener('change', () => { sort = order.value; render(); }); sortLabel.append(order);
    toolbar.append(filters, sortLabel); ability.append(toolbar);
    const tiles = node('div', 'ability-grid');
    let levers = r.levers.filter((l) => {
      const b = before?.levers?.[l.id];
      return filter === 'all' || (filter === 'missing' && l.value == null) || (filter === 'attention' && (l.value == null || l.value < l.target || l.id === 'pageVisitors')) || (filter === 'up' && b != null && l.value != null && l.value > b) || (filter === 'down' && b != null && l.value != null && l.value < b);
    });
    levers.sort(sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : sort === 'change' ? (a, b) => Math.abs((b.value ?? 0) - (before?.levers?.[b.id] ?? b.value ?? 0)) - Math.abs((a.value ?? 0) - (before?.levers?.[a.id] ?? a.value ?? 0)) : (a, b) => (a.value ?? -1) - (b.value ?? -1));
    for (const l of levers) tiles.append(abilityTile(l, before));
    if (!levers.length) tiles.append(p('No signals match this filter. Try All signals.'));
    ability.append(tiles);
    const gaps = panel('Complete the picture', 'These capabilities and outcomes are not collected by the current extension. They are not included in your score.',
      add(node('div', 'gap-grid'), ...['Saved searches & alert follow-up', 'Messages sent & reply rate', 'Connection acceptance rate', 'Meetings & qualified pipeline', 'TeamLink & CRM sync (plan dependent)', 'Smart Links engagement (plan dependent)'].map((text) => add(node('div', 'gap-item'), node('strong', null, text), node('span', 'status-pill neutral', 'Not measured')))));
    const credits = creditsPanel(items, saved, response.ok && response.body.storage !== false, (value, status, b) => persist({ ...saved, credits: value }, status, b));
    dynamic.replaceChildren(credits, explorer, top, pageHolder, ability, gaps);
  }

  function invitation() {
    const inv = latest?.inv;
    const verdict = invitationVerdict(inv, saved.weeklyTarget);
    const c = panel('Personal connection invitations', 'Keep this separate from invitations to follow your company Page.');
    const verdictLabel = node('span', 'status-pill ' + verdict.tone, verdict.label);
    const verdictText = p(verdict.text);
    c.append(verdictLabel);
    c.append(add(node('div', 'metric-grid compact'), number(inv?.week, 'Recent pending · 7 days', 'At the latest sync'), number(inv?.pending, 'All pending', 'Not an acceptance rate')), verdictText);
    const form = node('form', 'inline-form');
    const target = input('Your weekly planning goal', 'number', saved.weeklyTarget, { min: 1, max: 1000 });
    const status = node('p', 'status'); status.setAttribute('role', 'status');
    const save = node('button', 'btn line small', 'Update goal'); save.type = 'submit';
    form.append(target.label, save, status); form.addEventListener('submit', (e) => { e.preventDefault(); persist({ ...saved, weeklyTarget: Number(target.input.value) }, status, save); });
    const rows = weeklyInvites(items).rows;
    const preview = node('label', 'goal-preview');
    const slider = node('input'); slider.type = 'range'; slider.min = 1; slider.max = 1000; slider.step = 1; slider.value = saved.weeklyTarget;
    const output = node('output', null, `${saved.weeklyTarget}/week`);
    preview.append(node('span', null, 'Preview a weekly planning goal'), slider, output);
    const graph = node('div');
    const selected = p('Select a bar to inspect that week.'); selected.setAttribute('aria-live', 'polite');
    const redraw = () => {
      const value = Number(target.input.value);
      if (!Number.isInteger(value) || value < 1 || value > 1000) return;
      slider.value = value; output.textContent = `${value}/week${value !== saved.weeklyTarget ? ' · preview only' : ''}`;
      const v = invitationVerdict(inv, value); verdictLabel.className = 'status-pill ' + v.tone; verdictLabel.textContent = v.label; verdictText.textContent = v.text;
      graph.replaceChildren(barChart(rows, value, { onSelect: (row) => { selected.textContent = `7 days to ${date(row.end)}: ${row.count} recent invitations still pending, ${Math.round(row.count / value * 100)}% of your preview goal. This is not total sends.`; } }));
    };
    slider.addEventListener('input', () => { target.input.value = slider.value; redraw(); }); target.input.addEventListener('input', redraw);
    if (!response.ok || response.body.storage === false) save.disabled = true;
    c.append(form, p('A planning goal is not a LinkedIn quota or a safe sending limit. Accepted requests disappear from the Sent list, so these counts are lower bounds. We cannot yet determine “not enough” or “too many” from volume alone.'));
    c.append(preview);
    if (rows.length) { redraw(); c.append(graph, selected); }
    c.append(link('Review invitations on LinkedIn', 'https://www.linkedin.com/mynetwork/invitation-manager/sent/'));
    return c;
  }

  function abilityTile(l, before) {
    const old = before?.levers?.[l.id];
    const status = l.value == null ? 'Not measured' : l.id === 'pageVisitors' ? 'Unverified proxy' : l.value < l.target ? 'Review' : 'At reference';
    const [formula, caveat, action] = EXPLAIN[l.id];
    const tile = node('article', 'ability-tile');
    tile.style.setProperty('--status', scoreColor(l.value, l.target));
    tile.append(add(node('div', 'cardhead'), node('h3', null, l.name), node('span', 'status-pill ' + (l.id === 'pageVisitors' ? 'warn' : scoreTone(l.value, l.target)), status)));
    tile.append(add(node('div', 'ability-value'), node('strong', null, l.value == null ? '—' : l.value + '%'), node('span', 'change ' + (l.value != null && old != null && l.value < old ? 'decrease' : ''), delta(l.value, old))));
    const meter = node('div', 'ability-meter');
    const fill = node('span'); fill.style.width = (l.value ?? 0) + '%';
    const mark = node('i'); mark.style.left = l.target + '%'; meter.append(fill, mark);
    tile.append(meter, p(`${formula} · model reference ${l.target}%`));
    const detail = node('details');
    detail.append(node('summary', null, 'Evaluate this signal'), p(caveat), node('h4', null, 'Next review'), p(action));
    const pts = [...items].reverse().map((it) => ({ at: it.at, value: it.levers?.[l.id] ?? null }));
    if (pts.some((pt) => pt.value != null)) detail.append(trendChart(pts, [{ key: 'value', name: l.name, color: scoreColor(l.value, l.target), colorForValue: (v) => scoreColor(v, l.target) }]));
    detail.append(link('Open the source on LinkedIn', l.source)); tile.append(detail); return tile;
  }

  function renderPage() {
    const page = saved.page;
    const totals = pageTotals(page.entries);
    const c = panel('Company Page · follower invitations', 'Manual admin ledger · saved privately to your Gauge account. The current extension does not read Page invitation credits or sends.');
    c.classList.add('page-tracker');
    c.append(add(node('div', 'cardhead'), node('h3', null, page.name || 'Your company Page'), node('span', 'status-pill neutral', 'Admin figures · manually entered')));
    const metrics = node('div', 'metric-grid');
    metrics.append(number(page.balance, 'Available invitation credits', page.balanceAt ? `Observed ${date(page.balanceAt)}` : 'Enter the balance in your Page admin view'), number(page.allowance, 'Monthly credit allowance', page.balanceAt ? `Observed ${date(page.balanceAt)}` : 'Enter your Page’s displayed allowance'));
    for (const [key, title] of [['week', 'Last 7 days · logged'], ['previousMonth', 'Last calendar month · logged']]) {
      const t = totals[key]; metrics.append(number(t.total, title, `${t.loggedDays}/${t.days} days recorded · ${t.start} to ${t.end}`));
    }
    c.append(metrics, p(`This month: ${totals.month.total ?? 'no'} logged invitations · ${totals.month.loggedDays}/${totals.month.days} elapsed days recorded. Missing days are unknown, not zero. These are recorded sends, not net credits consumed.`));
    if (page.balanceAt && page.balanceAt.slice(0, 7) !== dateKey().slice(0, 7)) c.append(p('This credit snapshot is from an earlier month. Refresh it in LinkedIn after the monthly renewal; it is not a current balance.'));
    c.append(p('LinkedIn shares credits across all Page admins and renews them on the first of the month. Sending uses a credit; acceptance returns it, sometimes up to 72 hours later. The balance cannot be calculated by subtracting invitations sent from the monthly allowance.'));
    c.append(link('LinkedIn’s current Page invitation rules', PAGE_HELP));
    const why = node('details', 'methodology');
    why.append(node('summary', null, 'Where do I find the quota, and what should I evaluate?'), p('Open your company Page’s admin view and select Invite connections / Invite to follow. Copy the available balance and any displayed monthly allowance. LinkedIn is rolling out changes for free and Premium Pages, so Gauge does not assume a universal 250-credit quota. Page invitations are distinct from personal connections and Sales Navigator InMail.'), p('Review unused credits alongside audience fit and invitation acceptance. Exhausted credits mean no more invitations until credits return or renew. A high sending count is not proof of follower growth. Record daily totals across all admins only if you can verify them; this ledger is not automatically shared with other admins.'));
    c.append(why);
    const settings = node('details', 'tracker-editor'); settings.open = !page.balanceAt;
    settings.append(node('summary', null, 'Update Page credit snapshot'));
    const form = node('form', 'tracker-form');
    const name = input('Company Page name', 'text', page.name, { maxLength: 80 });
    const allowance = input('Monthly allowance (leave blank if unknown)', 'number', page.allowance ?? '', { min: 0, max: 100000 }); allowance.input.required = false;
    const balance = input('Available credits (leave blank if unknown)', 'number', page.balance ?? '', { min: 0, max: 100000 }); balance.input.required = false;
    const asOf = input('Snapshot date', 'date', page.balanceAt || dateKey(), { max: dateKey() });
    const status = node('p', 'status'); status.setAttribute('role', 'status');
    const save = node('button', 'btn small', 'Save credit snapshot'); save.type = 'submit';
    form.append(name.label, allowance.label, balance.label, asOf.label, save, status);
    form.addEventListener('submit', (e) => { e.preventDefault(); persist({ ...saved, page: { ...page, name: name.input.value, allowance: allowance.input.value === '' ? null : Number(allowance.input.value), balance: balance.input.value === '' ? null : Number(balance.input.value), balanceAt: asOf.input.value } }, status, save); });
    settings.append(form); c.append(settings);
    const log = node('details', 'tracker-editor'); log.append(node('summary', null, 'Record or correct daily invitations'));
    const entry = node('form', 'tracker-form');
    const day = input('Date invitations were sent', 'date', dateKey(), { max: dateKey() });
    const sent = input('Total invitations sent that day (0 if none)', 'number', '', { min: 0, max: 100000 });
    const msg = node('p', 'status'); msg.setAttribute('role', 'status');
    const record = node('button', 'btn small', 'Save daily total'); record.type = 'submit';
    entry.append(day.label, sent.label, record, msg);
    entry.addEventListener('submit', (e) => { e.preventDefault(); const entries = page.entries.filter((x) => x.date !== day.input.value); entries.push({ date: day.input.value, sent: Number(sent.input.value) }); persist({ ...saved, page: { ...page, entries } }, msg, record); });
    c.insertBefore(pageActivityGraph(page.entries, dateKey(), (reading) => {
      day.input.value = reading.date; sent.input.value = reading.count ?? ''; log.open = true;
      entry.scrollIntoView({ behavior: 'smooth', block: 'center' }); sent.input.focus({ preventScroll: true });
    }), why);
    log.append(p('Enter one verified total per day for this Page. Saving the same date replaces its previous count. Keep up to 366 dates; delete an old entry when full.'), entry);
    if (page.entries.length) {
      const table = node('table', 'tbl'); table.append(add(node('thead'), add(node('tr'), node('th', null, 'Date'), node('th', null, 'Sent'), node('th', null, 'Correction'))));
      const tbody = node('tbody');
      for (const e of page.entries) {
        const actions = node('td');
        actions.append(button('Edit', () => { day.input.value = e.date; sent.input.value = e.sent; sent.input.focus(); }), button('Delete', () => persist({ ...saved, page: { ...page, entries: page.entries.filter((x) => x.date !== e.date) } }, msg, record)));
        tbody.append(add(node('tr'), node('td', null, e.date), node('td', null, e.sent), actions));
      }
      table.append(tbody); log.append(add(node('div', 'ledger-scroll'), table));
    }
    c.append(log);
    if (!response.ok || response.body.storage === false) {
      c.prepend(p('Saved settings are unavailable. Refresh before editing to avoid replacing existing data.'));
      for (const b of c.querySelectorAll('button')) b.disabled = true;
    }
    pageHolder.replaceChildren(c);
  }
  select.addEventListener('change', () => { period = select.value; render(); });
  render(); renderPage(); return root;
}

function input(text, type, value, attrs = {}) {
  const label = node('label', 'field');
  const control = node('input'); control.type = type; control.value = value; control.required = true;
  for (const [key, val] of Object.entries(attrs)) control[key] = val;
  label.append(node('span', null, text), control); return { label, input: control };
}
