import test from 'node:test';
import assert from 'node:assert/strict';
import { dateRange, liftHistory, muscleSets, oneRepMax, weeklyChange } from './public/stats.js';

test('one-rep max ignores warmups and high reps', () => {
  assert.equal(oneRepMax({ type: 'normal', kg: 90, reps: 10 }), 120);
  assert.equal(oneRepMax({ type: 'normal', kg: 100, reps: 1 }), 100);
  assert.equal(oneRepMax({ type: 'warmup', kg: 90, reps: 10 }), null);
  assert.equal(oneRepMax({ type: 'normal', kg: 40, reps: 20 }), null);
});

test('weekly weight change', () => {
  assert.ok(Math.abs(weeklyChange(Array.from({ length: 28 }, (_, i) => 80 - i * 0.1)) + 0.7) < 1e-9);
  assert.equal(weeklyChange([80, 79, null, 78]), null);
});

test('muscle sets split this week from the usual week', () => {
  const dates = dateRange(21, new Date(2026, 2, 1));
  assert.equal(dates.at(-1), '2026-03-01');
  const w = (date, n) => ({ date, exercises: [{ name: 'Bench', muscle: 'chest', sets: [{ type: 'warmup' }, ...Array(n).fill({ type: 'normal', kg: 50, reps: 5 })] }] });
  const list = [w(dates[20], 4), w(dates[10], 3), w(dates[2], 5)];
  assert.deepEqual(muscleSets(list, dates), [{ muscle: 'chest', now: 4, usual: 4 }]);
  assert.deepEqual(liftHistory(list, 'Bench').map((p) => p.date), [dates[2], dates[10], dates[20]]);
});
