import { isSignedIn } from '../lib/auth.js';
import { load, save } from '../lib/store.js';

const number = (max) => (v) => Number.isFinite(v) && v >= 0 && v <= max;
const FIELDS = {
  sessions: (v) => Array.isArray(v) && v.length <= 2 && v.every((s) => ['gym', 'boulder'].includes(s)),
  rest: (v) => typeof v === 'boolean',
  steps: number(200000),
  kcal: number(20000),
  protein: number(1000),
  carbs: number(2000),
  creatine: (v) => typeof v === 'boolean',
  sleep: number(1440),
  wake: number(1439),
};
const GOALS = ['kcalMin', 'kcalMax', 'protein', 'carbs'];

/** Body is {date, field, value} (null goes back to the synced value) or {goals}. */
export async function POST(request) {
  if (!isSignedIn(request)) return Response.json({ error: 'Sign in' }, { status: 401 });
  const { date, field, value, goals } = await request.json();
  const entries = (await load('entries.json')) ?? { goals: {}, days: {} };

  if (goals !== undefined) {
    if (!GOALS.every((g) => number(20000)(goals?.[g]) && goals[g] > 0) || goals.kcalMin > goals.kcalMax) return Response.json({ error: 'Bad goal' }, { status: 400 });
    entries.goals = Object.fromEntries(GOALS.map((g) => [g, goals[g]]));
  } else {
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && Object.hasOwn(FIELDS, field) && (value === null || FIELDS[field](value));
    if (!valid) return Response.json({ error: 'Bad entry' }, { status: 400 });
    const day = (entries.days[date] ??= {});
    if (value === null) delete day[field];
    else day[field] = value;
  }
  await save('entries.json', entries);
  return Response.json(entries);
}
