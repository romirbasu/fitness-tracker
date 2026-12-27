// Pure calculations, kept apart from the page so they can be tested.
export const mean = (values) => {
  const kept = values.filter((v) => v != null);
  return kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : null;
};

export function dateRange(count, today = new Date()) {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (count - 1 - i), 12);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  });
}

/** Epley estimate. Sets above 12 reps are left out because the formula drifts there. */
export function oneRepMax(set) {
  if (set.type === 'warmup' || !set.kg || !set.reps || set.reps > 12) return null;
  return set.reps === 1 ? set.kg : set.kg * (1 + set.reps / 30);
}

export function liftHistory(workouts, name) {
  return workouts
    .flatMap((w) => {
      const sets = w.exercises.filter((e) => e.name === name).flatMap((e) => e.sets);
      const best = sets.map((s) => ({ ...s, max: oneRepMax(s) })).filter((s) => s.max).sort((a, b) => b.max - a.max)[0];
      return best ? [{ date: w.date, max: best.max, kg: best.kg, reps: best.reps }] : [];
    })
    .reverse();
}

/** Working sets per muscle in the last 7 days, and per week over the days before that. */
export function muscleSets(workouts, dates) {
  const week = new Set(dates.slice(-7)), before = new Set(dates.slice(0, -7)), out = {};
  for (const w of workouts) {
    const field = week.has(w.date) ? 'now' : before.has(w.date) ? 'usual' : null;
    if (!field) continue;
    for (const e of w.exercises) {
      const row = (out[e.muscle] ??= { muscle: e.muscle, now: 0, usual: 0 });
      row[field] += e.sets.filter((s) => s.type !== 'warmup').length;
    }
  }
  return Object.values(out)
    .map((r) => ({ ...r, usual: (r.usual / before.size) * 7 }))
    .sort((a, b) => b.usual - a.usual || b.now - a.now);
}

/** Change per week from a straight-line fit, or null when there are too few readings. */
export function weeklyChange(values) {
  const points = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (points.length < 6 || points.at(-1)[0] - points[0][0] < 14) return null;
  const mx = mean(points.map((p) => p[0])), my = mean(points.map((p) => p[1]));
  const top = points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0);
  return (top / points.reduce((s, [x]) => s + (x - mx) ** 2, 0)) * 7;
}

export const rolling = (values, size) =>
  values.map((_, i) => mean(values.slice(Math.max(0, i - size + 1), i + 1)));
