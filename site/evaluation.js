// Evaluation rules deliberately distinguish observations, planning goals and unknown outcomes.
export const DEFAULT_TARGET = 100; // Example planning goal, never a LinkedIn limit.
export const PAGE_HELP = 'https://www.linkedin.com/help/linkedin/answer/a547492';
const DAY = 86400000;
export const dateKey = (date = new Date()) => date.toISOString().slice(0, 10);
export function emptyEvaluation() {
  return { weeklyTarget: DEFAULT_TARGET, page: { name: '', allowance: null, balance: null, balanceAt: null, entries: [] } };
}
export function pageTotals(entries, now = new Date()) {
  const end = dateKey(now);
  const month = end.slice(0, 7) + '-01';
  const previousEnd = dateKey(new Date(Date.parse(month) - DAY));
  const ranges = { week: [dateKey(new Date(Date.parse(end) - 6 * DAY)), end],
    month: [month, end], previousMonth: [previousEnd.slice(0, 7) + '-01', previousEnd] };
  return Object.fromEntries(Object.entries(ranges).map(([key, [start, finish]]) => {
    const rows = entries.filter((e) => e.date >= start && e.date <= finish);
    return [key, { total: rows.length ? rows.reduce((sum, e) => sum + e.sent, 0) : null,
      loggedDays: rows.length, days: Math.round((Date.parse(finish) - Date.parse(start)) / DAY) + 1, start, end: finish }];
  }));
}
export function comparisonReading(items, period) {
  if (items.length < 2) return null;
  if (period === 'previous') return items[1];
  const cutoff = Date.parse(items[0].at) - Number(period) * DAY;
  return items.slice(1).find((it) => Date.parse(it.at) <= cutoff) || items.at(-1);
}
export function invitationVerdict(inv, target) {
  if (!Number.isInteger(inv?.week)) return { label: 'Not measured', tone: 'neutral', text: 'Sync to read the invitations still pending from the last 7 days.' };
  if (inv.week > target) return { label: 'Review pace', tone: 'warn', text: `At least ${inv.week} invitations were sent in this window, above your ${target}/week plan. Review targeting and LinkedIn warnings before increasing activity.` };
  if (inv.week < target * .7) return { label: 'Below plan · incomplete count', tone: 'warn', text: `Only ${inv.week} recent pending invitations are visible against your ${target}/week plan. Check your actual sends before deciding to increase activity.` };
  return { label: 'Near plan · check quality', tone: 'neutral', text: 'Visible pending invitations are near your planning goal. Acceptance, replies and account restrictions are still needed to judge effectiveness.' };
}
