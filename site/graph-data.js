export const PLATFORM_SIGNALS = {
  salesnav: ['inmail', 'savedAccounts', 'savedLeads', 'lists'],
  linkedin: ['invites', 'groups', 'find', 'engage'],
};
const valid = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
export function platformScores(item) {
  const levers = item?.levers || {};
  const score = (keys) => {
    const values = keys.map((key) => levers[key]).filter(valid);
    return { value: values.length ? Math.round(values.reduce((sum, v) => sum + v, 0) / values.length) : null,
      measured: values.length, total: keys.length };
  };
  return { global: score(Object.values(PLATFORM_SIGNALS).flat()),
    salesnav: score(PLATFORM_SIGNALS.salesnav), linkedin: score(PLATFORM_SIGNALS.linkedin) };
}
export function windowReadings(items, days = 'all') {
  const sorted = items.filter((it) => Number.isFinite(Date.parse(it.at))).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (!sorted.length || days === 'all') return sorted;
  const cutoff = Date.parse(sorted.at(-1).at) - Number(days) * 86400000;
  return sorted.filter((it) => Date.parse(it.at) >= cutoff);
}
export function lineSegments(items, key) {
  const segments = []; let segment = [];
  items.forEach((item, i) => {
    if (valid(item[key])) segment.push({ item, i, value: item[key] });
    else if (segment.length) { segments.push(segment); segment = []; }
  });
  if (segment.length) segments.push(segment);
  return segments;
}
export function dailyEntries(entries, days, end) {
  const byDate = new Map(entries.map((e) => [e.date, e.sent]));
  const endMs = Date.parse(end.slice(0, 10));
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(endMs - (days - i - 1) * 86400000).toISOString().slice(0, 10);
    return { date, count: byDate.has(date) ? byDate.get(date) : null };
  });
}
