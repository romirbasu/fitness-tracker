// How each goal is scored, kept apart from the page so it can be tested.
export const STEPS = 10000, SLEEP = 7 * 60, WAKE = 7 * 60;
export const FIELDS = ['training', 'steps', 'food', 'sleep', 'wake'];
export const DEFAULT_GOALS = { kcalMin: 1900, kcalMax: 2350, protein: 120, carbs: 250 };

// The weekly routine, Sunday first. Creatine also counts from this date.
export const PLAN_START = '2026-12-27';
const PLAN = ['Legs', 'Bouldering', 'Upper', 'Lower', 'Bouldering', 'Push', 'Pull'];

const GYM_TYPES = ['strength_training', 'indoor_cardio'];
const BOULDER_TYPES = ['bouldering', 'indoor_climbing', 'rock_climbing'];
const FOOD_WEIGHTS = { kcal: 50, protein: 30, carbs: 10, creatine: 10 };
// With fewer goals recorded than this, a day's score would mislead.
const ENOUGH = 3;

export const iso = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

export function addDays(date, n) {
  const d = new Date(`${date}T12:00`);
  d.setDate(d.getDate() + n);
  return iso(d);
}

/** Monday to Sunday around a date. */
export function weekOf(date) {
  const monday = addDays(date, -((new Date(`${date}T12:00`).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export const planFor = (date) => (date < PLAN_START ? null : PLAN[new Date(`${date}T12:00`).getDay()]);
export const goalsFrom = ({ entries }) => ({ ...DEFAULT_GOALS, ...entries?.goals });

/** Synced values, with anything typed in by hand on top. */
export function valuesFor(date, { snapshot, entries }) {
  const synced = snapshot?.days[date] ?? {};
  const did = (types) => snapshot?.activities.some((a) => a.date === date && types.includes(a.type) && a.minutes >= 10);
  const gym = snapshot?.workouts.some((w) => w.date === date) || did(GYM_TYPES);
  const get = (field) => synced[field] ?? null;
  return {
    sessions: [...(gym ? ['gym'] : []), ...(did(BOULDER_TYPES) ? ['boulder'] : [])], rest: false,
    steps: get('steps'), kcal: get('kcal'), protein: get('protein'), carbs: get('carbs'), creatine: false,
    sleep: get('sleep'), wake: get('wake'),
    ...entries?.days[date],
  };
}

/** Reads a score off straight lines between [value, score] points, flat beyond the ends. */
function curve(value, points) {
  const next = points.findIndex(([x]) => value <= x);
  if (next === 0) return points[0][1];
  if (next === -1) return points.at(-1)[1];
  const [[x0, y0], [x1, y1]] = [points[next - 1], points[next]];
  return y0 + ((value - x0) / (x1 - x0)) * (y1 - y0);
}

/** Gym day: gym 100, only bouldering 40. Bouldering day: bouldering 100, only gym 80. Neither: 0. */
function training({ sessions, rest }, date) {
  if (rest) return sessions.length ? 100 : null;
  if (sessions.length !== 1) return sessions.length ? 100 : 0;
  if (planFor(date) === 'Bouldering') return sessions[0] === 'boulder' ? 100 : 80;
  return sessions[0] === 'gym' ? 100 : 40;
}

/** Each part of the food score, 0 to 100, or null when it isn't known. */
export function foodParts({ kcal, protein, carbs, creatine }, date, goals) {
  const { kcalMin: min, kcalMax: max } = goals;
  const reach = (value, goal) => (value == null ? null : Math.min(100, (value / goal) * 100));
  return {
    kcal: kcal == null ? null : curve(kcal, [[min / 2, 0], [min, 100], [max, 100], [max * 1.3, 0]]),
    protein: reach(protein, goals.protein),
    carbs: reach(carbs, goals.carbs),
    creatine: creatine ? 100 : date < PLAN_START ? null : 0,
  };
}

function food(values, date, today, goals) {
  // Halfway through today, low calories only mean there is still food to come.
  if (date === today && (values.kcal ?? 0) < goals.kcalMin) return null;
  // Once the day is over, food that wasn't logged counts as badly as it gets.
  if (values.kcal == null) return 0;
  const known = Object.entries(foodParts(values, date, goals)).filter(([, p]) => p != null);
  const total = known.reduce((sum, [part]) => sum + FOOD_WEIGHTS[part], 0);
  return known.reduce((sum, [part, p]) => sum + p * FOOD_WEIGHTS[part], 0) / total;
}

/** 0 to 100 for one goal, or null when it doesn't count towards the day. */
export function points(field, values, date, today, goals = DEFAULT_GOALS) {
  if (date > today) return null;
  if (field === 'training') return training(values, date) || (date === today ? null : training(values, date));
  if (field === 'food') return food(values, date, today, goals);
  const value = values[field];
  if (value == null) return null;
  if (field === 'steps') return curve(value, [[0, 0], [STEPS, 100]]);
  if (field === 'sleep') return curve(value, [[4 * 60, 0], [SLEEP, 100]]);
  return curve(value, [[WAKE, 100], [8 * 60, 85], [9 * 60, 55], [10 * 60, 20], [10.5 * 60, 0]]);
}

/** Whole points, where only a goal that was really met shows 100. */
export const whole = (p) => (p == null ? null : p < 100 ? Math.min(99, Math.round(p)) : 100);

/** 'hit' (100), 'good' (80 up), 'part', 'miss' (0), 'rest', 'open' (today, still to come), 'none' (nothing recorded) or 'future'. */
export function status(field, values, date, today, goals) {
  if (date > today) return 'future';
  const p = whole(points(field, values, date, today, goals));
  if (p == null) return field === 'training' && values.rest ? 'rest' : date === today ? 'open' : 'none';
  return p === 100 ? 'hit' : p >= 80 ? 'good' : p > 0 ? 'part' : 'miss';
}

/** The day out of 100: the average of the goals that count, and how many did. */
export function dayScore(values, date, today, goals) {
  const counted = FIELDS.map((f) => points(f, values, date, today, goals)).filter((p) => p != null);
  // Unlogged food lowers the score, but isn't data that makes a day worth scoring.
  const recorded = counted.length - (date < today && values.kcal == null ? 1 : 0);
  return { counted: counted.length, score: recorded < ENOUGH ? null : whole(counted.reduce((a, b) => a + b) / counted.length) };
}
