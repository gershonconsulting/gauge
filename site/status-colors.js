export const STATUS_COLORS = { bad: '#d32f2f', warn: '#dd7900', good: '#16804a', neutral: '#777777' };
export function scoreTone(value, target = 70) {
  if (!Number.isFinite(value)) return 'neutral';
  return value >= target ? 'good' : value < target * 4 / 7 ? 'bad' : 'warn';
}
export const scoreColor = (value, target = 70) => STATUS_COLORS[scoreTone(value, target)];
