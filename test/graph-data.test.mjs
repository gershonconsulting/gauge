import test from 'node:test';
import assert from 'node:assert/strict';
import { platformScores, windowReadings, lineSegments, dailyEntries } from '../site/graph-data.js';

test('platform and global percentages exclude unverified Page proxy and unknown signals', () => {
  const result = platformScores({ levers: { inmail: 80, savedLeads: 40, invites: 0, groups: 100, pageVisitors: 100 } });
  assert.deepEqual(result.salesnav, { value: 60, measured: 2, total: 4 });
  assert.deepEqual(result.linkedin, { value: 50, measured: 2, total: 4 });
  assert.equal(result.global.value, 55);
  assert.equal(platformScores({ levers: { pageVisitors: 100, savedLeads: null } }).global.value, null);
  assert.equal(platformScores({ levers: { inmail: 0 } }).global.value, 0);
});
test('chart ranges sort dates and filter from newest reading instead of filling missing history', () => {
  const points = [{ at: '2026-12-04' }, { at: '2026-10-01' }, { at: '2026-11-15' }, { at: 'invalid' }];
  assert.deepEqual(windowReadings(points, 30).map((it) => it.at), ['2026-11-15', '2026-12-04']);
  assert.equal(windowReadings(points, 'all').length, 3);
  assert.deepEqual(windowReadings([], 30), []);
});
test('missing readings break trend lines; a genuine zero is kept', () => {
  const result = lineSegments([{ v: 0 }, { v: 20 }, { v: null }, { v: 40 }, {}, { v: 60 }], 'v');
  assert.deepEqual(result.map((part) => part.map((pt) => pt.value)), [[0, 20], [40], [60]]);
});
test('Page daily chart distinguishes unknown days from recorded zero across a month boundary', () => {
  const result = dailyEntries([{ date: '2026-11-30', sent: 12 }, { date: '2026-12-02', sent: 0 }], 4, '2026-12-03');
  assert.deepEqual(result, [{ date: '2026-11-30', count: 12 }, { date: '2026-12-01', count: null }, { date: '2026-12-02', count: 0 }, { date: '2026-12-03', count: null }]);
});
