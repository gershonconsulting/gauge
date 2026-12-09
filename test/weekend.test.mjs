import test from 'node:test';
import assert from 'node:assert/strict';
import { isWeekendNY } from '../site/_worker.js';

test('isWeekendNY: Sat/Sun in New York are weekend, weekdays are not', () => {
  assert.equal(isWeekendNY(Date.parse('2026-12-05T23:00:00Z')), true);  // Sat 6pm ET
  assert.equal(isWeekendNY(Date.parse('2026-12-06T23:00:00Z')), true);  // Sun 6pm ET
  assert.equal(isWeekendNY(Date.parse('2026-12-07T23:00:00Z')), false); // Mon
  assert.equal(isWeekendNY(Date.parse('2026-12-04T23:00:00Z')), false); // Fri
  assert.equal(isWeekendNY(Date.parse('2026-12-07T03:00:00Z')), true);  // Sun 10pm ET still Sunday
});
