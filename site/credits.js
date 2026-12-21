import { pageTotals, dateKey } from './evaluation.js';
import { scoreTone, STATUS_COLORS } from './status-colors.js';
const n = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const add = (e, ...kids) => { e.append(...kids.filter(Boolean)); return e; };
const fmt = (v) => v == null ? 'Not read' : v.toLocaleString('en-US');
export function usedPercent(used, allowance) {
  return Number.isFinite(used) && Number.isFinite(allowance) && allowance > 0 ? Math.round(used / allowance * 1000) / 10 : null;
}
export function creditsPanel(items, saved, canSave, onSave) {
  const root = n('section', 'card credits-panel');
  root.append(n('span', 'eyebrow', 'YOUR SALES NAVIGATOR ALLOWANCES'), n('h2', null, 'What do you have, and how much have you used?'), n('p', 'muted', 'Actual counts and credit usage. These percentages are separate from your activity score. Click a card to update its figures.'));
  const values = saved.credits || { asOf: dateKey() };
  const month = dateKey().slice(0, 7);
  const currentMonth = values.asOf?.slice(0, 7) === month;
  const page = saved.page;
  const totals = pageTotals(page.entries);
  const monthAllowance = page.balanceAt?.slice(0, 7) === month ? page.allowance : null;
  const inmailBalance = values.inmailAvailable ?? items[0]?.inmailAvailable ?? null;
  const inmailAt = values.inmailAvailable != null ? values.asOf : items[0]?.at?.slice(0, 10);
  const rows = [
    { id: 'inmailSpent', name: 'InMail credits', used: currentMonth ? values.inmailSpent ?? null : null, allowance: 50, allowanceLabel: '50 new credits / month', available: inmailBalance, availableLabel: 'credits available', at: inmailAt,
      period: 'This calendar month', basis: 'Gross credits spent ÷ 50 monthly allocation', source: 'https://www.linkedin.com/help/linkedin/answer/a112784/',
      note: 'All Sales Navigator plans receive 50/month. You can hold up to 150, with rollover and returned credits. Available balance does not tell us monthly spend. Enter the actual spent count; we never infer it as 50 minus balance.' },
    { id: 'invitesSent', name: 'Connection invitations', used: values.invitesSent ?? null, allowance: values.inviteAllowance ?? null, allowanceLabel: values.inviteAllowance != null ? `${fmt(values.inviteAllowance)} / observed weekly cycle` : 'Account-specific weekly limit', available: values.invitesAvailable ?? null, availableLabel: 'invitations available', at: values.asOf,
      period: 'Observed LinkedIn weekly invitation cycle', basis: 'Verified cycle sends ÷ account-specific cycle allowance', source: 'https://www.linkedin.com/help/linkedin/answer/a550555?lang=en',
      note: `Sales Navigator does not give a universal published numeric weekly allowance. Enter a limit only if LinkedIn displays or confirms it. ${items[0]?.inv?.week != null ? `The latest sync found ${items[0].inv.week} recent requests still pending; accepted requests are missing, so this is not total sends or cycle usage.` : 'Pending requests cannot establish total sends.'}` },
    { id: 'connections', name: 'Accepted connections', used: values.connections ?? null, allowance: 30000, allowanceLabel: '30,000 lifetime network capacity', available: values.connections != null ? 30000 - values.connections : null, availableLabel: 'connection spaces remaining', at: values.asOf,
      period: 'Current network size · not monthly credits', basis: 'Accepted first-degree connections ÷ 30,000', source: 'https://www.linkedin.com/help/linkedin/answer/a551012/types-of-restrictions-for-sending-invitations',
      note: 'Connections are people who accepted, not invitations sent. This is the proportion of your network capacity occupied. More connections are not automatically better; the color indicates capacity headroom.' },
    { id: 'page', name: 'Company Page invitations', used: totals.month.total, allowance: monthAllowance, allowanceLabel: monthAllowance != null ? `${fmt(monthAllowance)} initial credits / month` : 'Use this Page’s admin allowance', available: page.balance, availableLabel: 'Page credits available', at: page.balanceAt,
      period: 'This calendar month · invites to follow the Page', basis: 'Logged sends ÷ initial monthly allowance', source: 'https://www.linkedin.com/help/linkedin/answer/a547492',
      incomplete: totals.month.loggedDays < totals.month.days,
      note: `Shared across all Page admins. Sales Navigator does not set the Page quota. Your ledger covers ${totals.month.loggedDays}/${totals.month.days} elapsed days; missing days are unknown. Accepted invitations return credits, so gross sends can exceed the initial allowance. Available balance is observed separately.` },
  ];
  const cards = n('div', 'credits-grid');
  const editor = n('details', 'credit-editor'); editor.append(n('summary', null, 'Update the actual counts and available balances'));
  const fields = new Map();
  for (const row of rows) {
    const percent = usedPercent(row.used, row.allowance);
    let tone = percent == null ? 'neutral' : scoreTone(percent);
    if (row.id === 'connections' || row.id === 'invitesSent') tone = percent == null ? 'neutral' : percent >= 90 ? 'bad' : percent >= 75 ? 'warn' : 'good';
    if (row.id === 'page' && row.incomplete && percent != null) tone = 'warn';
    if (row.id === 'page' && !row.incomplete && percent != null) {
      const now = new Date(); const elapsed = now.getUTCDate() / new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate() * 100;
      tone = scoreTone(percent, elapsed);
    }
    if (row.available === 0 && row.id !== 'connections') tone = 'bad';
    const card = n('button', 'credit-wallet'); card.type = 'button'; card.style.setProperty('--status', STATUS_COLORS[tone]); card.dataset.credit = row.id;
    card.setAttribute('aria-label', `Update ${row.name}`);
    const ring = n('span', 'credit-ring'); ring.style.setProperty('--used', `${Math.min(100, percent ?? 0)}%`);
    ring.append(n('strong', null, percent == null ? '—' : `${row.incomplete ? '≥' : ''}${percent}%`), n('span', null, row.id === 'connections' ? 'capacity occupied' : 'used'));
    const counts = add(n('div', 'credit-counts'), n('b', null, row.used == null ? 'Used: not measured' : `${fmt(row.used)} ${row.incomplete ? 'logged' : 'used'} / ${fmt(row.allowance)}`), n('span', null, row.allowanceLabel));
    card.append(n('h3', null, row.name), ring, counts, n('div', 'credit-available', `${fmt(row.available)} ${row.availableLabel}`), n('small', null, row.period), n('small', null, row.at ? `Observed ${row.at}` : 'No balance reading yet'));
    card.addEventListener('click', () => {
      if (row.id === 'page') { document.querySelector('.page-tracker')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      editor.open = true; fields.get(row.id)?.focus();
    });
    cards.append(card);
  }
  root.append(cards);
  const rules = n('details', 'methodology'); rules.append(n('summary', null, 'What each percentage means, and the official allowances'));
  for (const row of rows) {
    const a = n('a', null, 'LinkedIn’s rule'); a.href = row.source; a.target = '_blank'; a.rel = 'noopener';
    rules.append(n('h3', null, row.name), n('p', null, `${row.basis}. ${row.note}`), a);
  }
  root.append(rules);
  const form = n('form', 'tracker-form');
  const spec = [['asOf', 'Observation date', 'date'], ['inmailAvailable', 'InMail credits currently available', 'number'], ['inmailSpent', 'InMail credits spent this calendar month (gross)', 'number'], ['connections', 'Accepted first-degree connections', 'number'], ['inviteAllowance', 'Weekly invitation allowance confirmed by LinkedIn (optional)', 'number'], ['invitesSent', 'Invitations sent in that same weekly cycle', 'number'], ['invitesAvailable', 'Invitations available in that same cycle (optional)', 'number']];
  for (const [key, labelText, type] of spec) {
    const control = n('input'); control.type = type; control.value = values[key] ?? (key === 'asOf' ? dateKey() : '');
    if (type === 'number') { control.min = 0; control.max = key === 'connections' ? 30000 : 100000; control.step = 1; }
    else { control.max = dateKey(); control.required = true; }
    fields.set(key, control); form.append(add(n('label', 'field'), n('span', null, labelText), control));
  }
  const status = n('p', 'status'); status.setAttribute('role', 'status');
  const save = n('button', 'btn small', 'Save actual credit figures'); save.type = 'submit'; save.disabled = !canSave;
  form.append(save, status);
  form.addEventListener('submit', (e) => { e.preventDefault(); const credits = {}; for (const [key, control] of fields) credits[key] = key === 'asOf' ? control.value : control.value === '' ? null : Number(control.value); onSave(credits, status, save); });
  editor.append(n('p', 'muted', 'These entries are private to your Gauge account. Leave unknown counts blank. Company Page figures are updated in its separate ledger below.'), form); root.append(editor);
  return root;
}
