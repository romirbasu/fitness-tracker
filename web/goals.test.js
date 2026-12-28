import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_GOALS, dayScore, goalsFrom, planFor, points, status, valuesFor, weekOf, whole } from './public/goals.js';

// 2027-01-05 is a Tuesday (upper), 01-04 a Monday (bouldering).
const today = '2027-01-06', upper = '2027-01-05', bouldering = '2027-01-04', before = '2026-12-23';
const blank = { sessions: [], rest: false, steps: null, kcal: null, protein: null, carbs: null, creatine: false, sleep: null, wake: null };
const p = (field, values, date = upper) => whole(points(field, { ...blank, ...values }, date, today));
const state = (field, values, date = upper) => status(field, { ...blank, ...values }, date, today);

test('the weekly plan', () => {
  assert.deepEqual(weekOf(today).map(planFor), ['Bouldering', 'Upper', 'Lower', 'Bouldering', 'Push', 'Pull', 'Legs']);
  assert.equal(planFor(before), null);
});

test('training on a gym day, a bouldering day and a rest day', () => {
  const each = (date, rest = false) => [['gym', 'boulder'], ['gym'], ['boulder'], []].map((sessions) => p('training', { sessions, rest }, date));
  assert.deepEqual(each(upper), [100, 100, 40, 0]);
  assert.deepEqual(each(before), [100, 100, 40, 0]);
  assert.deepEqual(each(bouldering), [100, 80, 100, 0]);
  assert.deepEqual(each(upper, true), [100, 100, 100, null]);
  assert.equal(p('training', {}, today), null);
});

test('sleep and wake-up lose points gradually', () => {
  assert.deepEqual([420, 419, 390, 360, 300, 240, 100].map((sleep) => p('sleep', { sleep })), [100, 99, 83, 67, 33, 0, 0]);
  assert.deepEqual([400, 420, 421, 480, 540, 600, 630, 800].map((wake) => p('wake', { wake })), [100, 100, 99, 85, 55, 20, 0, 0]);
  assert.deepEqual([10000, 9999, 5000, 23].map((steps) => p('steps', { steps })), [100, 99, 50, 0]);
});

test('food: calories in range, protein, carbs and creatine', () => {
  const full = { protein: 120, carbs: 250, creatine: true };
  assert.deepEqual([1900, 2350].map((kcal) => p('food', { ...full, kcal })), [100, 100]);
  assert.deepEqual([900, 1425, 3055].map((kcal) => p('food', { ...full, kcal })), [50, 75, 50]);
  assert.equal(p('food', { ...full, kcal: 2100, creatine: false }), 90);
  assert.equal(p('food', { ...full, kcal: 2100, protein: 60 }), 85);
  assert.equal(p('food', { kcal: 2100, creatine: true }), 100);
  assert.equal(p('food', { ...full, kcal: 2100, creatine: false }, before), 100);
  assert.deepEqual([p('food', {}), p('food', { protein: 120 }), p('food', {}, today)], [0, 0, null]);
  assert.equal(state('food', {}), 'miss');
  assert.deepEqual([p('food', { ...full, kcal: 900 }, today), p('food', { ...full, kcal: 2000 }, today)], [null, 100]);
});

test('marks', () => {
  assert.deepEqual([state('sleep', { sleep: 420 }), state('sleep', { sleep: 419 }), state('sleep', { sleep: 300 }), state('sleep', { sleep: 200 }), state('sleep', {})], ['hit', 'good', 'part', 'miss', 'none']);
  assert.deepEqual([state('training', { rest: true }), state('training', {}, today), state('training', {}, '2027-01-07')], ['rest', 'open', 'future']);
});

test('the day score averages the goals that count', () => {
  const day = { ...blank, sessions: ['gym'], steps: 5000, sleep: 420, wake: 480 };
  assert.deepEqual(dayScore(day, upper, today, DEFAULT_GOALS), { counted: 5, score: 67 });
  assert.deepEqual(dayScore(day, today, today, DEFAULT_GOALS), { counted: 4, score: 84 });
  assert.deepEqual(dayScore({ ...blank, steps: 23 }, upper, today, DEFAULT_GOALS), { counted: 3, score: null });
});

test('typed values and goals win, and the watch tells bouldering from a commute', () => {
  const act = (type, minutes) => ({ date: upper, type, minutes });
  const snapshot = { days: { [upper]: { steps: 5, sleep: 400, protein: 80 } }, workouts: [{ date: upper }], activities: [act('cycling', 30), act('bouldering', 34)] };
  const v = valuesFor(upper, { snapshot, entries: { days: { [upper]: { sleep: 450, creatine: true } } } });
  assert.deepEqual([v.sessions, v.steps, v.sleep, v.protein, v.creatine], [['gym', 'boulder'], 5, 450, 80, true]);
  assert.deepEqual(valuesFor(upper, { snapshot: { ...snapshot, workouts: [], activities: [act('cycling', 30), act('bouldering', 5)] } }).sessions, []);
  assert.equal(goalsFrom({ entries: { goals: { kcalMax: 2200 } } }).kcalMax, 2200);
  assert.equal(goalsFrom({ entries: null }).kcalMin, 1900);
});
