// Email subject standard (2026-12-01): TOOL by Gershon.AI - CLIENT - What - el1 · el2
import test from 'node:test';
import assert from 'node:assert/strict';
import { gaSubject, reportEmail } from '../site/_worker.js';

test('gaSubject joins parts with " - " and elements with " · "', () => {
  assert.equal(gaSubject('Gauge', 'Gershon Consulting', 'Daily report Dec 1, 2026', ['2 new sign-ins', '3 tested']),
    'Gauge by Gershon.AI - Gershon Consulting - Daily report Dec 1, 2026 - 2 new sign-ins · 3 tested');
  assert.equal(gaSubject('Gauge', '', 'X', [null, '', 'a\nb']), 'Gauge by Gershon.AI - Gershon Consulting - X - a b');
  assert.equal(gaSubject('Gauge', 'WALLIX', 'X'), 'Gauge by Gershon.AI - WALLIX - X');
});

test('daily report subject follows the standard, no legacy prefix', () => {
  const sum = { totals: { signedIn: 4, graded: 3, tests: 5, average: 70, grades: { A: 1, B: 1, C: 1, D: 0, F: 0 }, invited: 0, shared: 1 },
    recent: { signedIn: 1, tested: 2, average: 65 }, people: [] };
  const now = Date.parse('2026-12-01T23:00:00Z');
  const { subject } = reportEmail(sum, now - 86400000, now, []);
  assert.equal(subject, 'Gauge by Gershon.AI - Gershon Consulting - Daily report Nov 30, 2026 – Dec 1, 2026 - 1 new sign-in · 2 tested');
  assert.doesNotMatch(subject, /Gauge Report|\[|TEST/);
});
