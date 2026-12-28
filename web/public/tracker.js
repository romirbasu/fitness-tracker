import { SLEEP, STEPS, addDays, dayScore, foodParts, goalsFrom, iso, planFor, points, status, valuesFor, weekOf, whole } from './goals.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const num = (v) => Math.round(v).toLocaleString('en');
const pad = (n) => String(n).padStart(2, '0');
const hm = (min) => `${Math.floor(min / 60)}h ${pad(Math.round(min % 60))}`;
const clock = (min) => `${Math.floor(min / 60) % 12 || 12}:${pad(min % 60)} ${min < 720 ? 'am' : 'pm'}`;
const show = (date, options) => new Date(`${date}T12:00`).toLocaleDateString('en-GB', options);

let data, today = iso(new Date()), selected = today;
const goals = () => goalsFrom(data);

function trainingText({ sessions, rest }) {
  const plan = planFor(selected), day = rest ? 'Rest day' : plan && `${plan} day`;
  return [day, sessions.map((s) => ({ gym: 'Gym', boulder: 'Bouldering' })[s]).join(' + ')].filter(Boolean).join(': ') || 'Goal: gym';
}

const HABITS = [
  { field: 'training', name: 'Training', goal: trainingText, value: (v) => v.sessions.length && `${pointsOf('training', selected)}%` },
  { field: 'steps', name: 'Steps', goal: () => `Goal: ${num(STEPS)}`, value: (v) => v.steps != null && num(v.steps) },
  { field: 'food', name: 'Calories', goal: () => `Goal: ${num(goals().kcalMin)} to ${num(goals().kcalMax)}`, value: (v) => v.kcal != null && num(v.kcal) },
  { field: 'sleep', name: 'Sleep', goal: () => `Goal: ${SLEEP / 60} hours`, value: (v) => v.sleep != null && hm(v.sleep) },
  { field: 'wake', name: 'Up early', goal: () => 'Goal: by 7 am', value: (v) => v.wake != null && clock(v.wake) },
];
const pointsOf = (field, date) => whole(points(field, valuesFor(date, data), date, today, goals()));
const statusOf = (field, date) => status(field, valuesFor(date, data), date, today, goals());
const scoreOf = (date) => dayScore(valuesFor(date, data), date, today, goals());
// Shown until the sync fills a value in.
const BLANK = { open: 'Not in yet', none: 'No data', rest: 'Rest day', miss: 'None' };
const WORDS = { rest: 'rest day', open: 'not yet', none: 'no data', future: '' };
const wordsFor = (state, p) => WORDS[state] ?? `${p} points`;

function mark(state, p) {
  return el('i', { className: `mark ${state}`, role: 'img', ariaLabel: wordsFor(state, p), textContent: ['good', 'part'].includes(state) ? p : '' });
}

/** Protein, carbs and a creatine button, under the calories. */
function foodDetails(values) {
  const parts = foodParts(values, selected, goals());
  const amount = (name, key) => el('span', { className: parts[key] === 100 ? 'met' : '' }, `${name} `, el('b', { textContent: values[key] == null ? '–' : num(values[key]) }), ` / ${goals()[key]} g`);
  const creatine = el('button', { type: 'button', ariaPressed: String(values.creatine), textContent: `${values.creatine ? '✓ ' : ''}Creatine 5 g` });
  creatine.addEventListener('click', () => { creatine.disabled = true; send({ date: selected, field: 'creatine', value: values.creatine ? null : true }); });
  return el('div', { className: 'details' }, amount('Protein', 'protein'), amount('Carbs', 'carbs'), creatine);
}

function draw() {
  const values = valuesFor(selected, data);
  $('day-name').textContent = selected === today ? 'Today' : selected === addDays(today, -1) ? 'Yesterday' : show(selected, { weekday: 'long', day: 'numeric', month: 'short' });
  const { score, counted } = scoreOf(selected), of = values.rest && !values.sessions.length ? HABITS.length - 1 : HABITS.length;
  $('score').replaceChildren(...(score == null ? [selected === today ? 'No score yet' : 'No score'] : [el('b', { textContent: score }), ' / 100']));
  $('score-note').textContent = score == null ? 'A score needs at least 3 goals with data.'
    : [selected === today && 'So far today', counted < of && `Based on the ${counted} goals with data`].filter(Boolean).join('. ');
  $('day').replaceChildren(...HABITS.map((h) => {
    const v = h.value(values), state = statusOf(h.field, selected), p = pointsOf(h.field, selected);
    const button = el('button', { type: 'button', ariaLabel: `${h.name}: ${v || ''} ${wordsFor(state, p)}. Edit` },
      mark(state, p),
      el('span', {}, el('strong', { textContent: h.name }), el('small', { textContent: h.goal(values) })),
      el('span', { className: v ? 'value' : 'value empty', textContent: v || (h.field === 'food' && state === 'miss' ? 'Not logged' : BLANK[state]) }));
    if (p != null) {
      const fill = el('i');
      fill.style.width = `${p}%`;
      button.append(el('span', { className: `bar ${state}` }, fill));
    }
    button.addEventListener('click', () => openEdit(h, values));
    return el('li', {}, button, ...(h.field === 'food' ? [foodDetails(values)] : []));
  }));

  const week = weekOf(selected), current = week.includes(today);
  const scores = week.map((d) => scoreOf(d).score);
  const average = (all) => {
    const done = all.filter((p, i) => p != null && week[i] < today);
    return done.length ? Math.round(done.reduce((a, b) => a + b) / done.length) : '–';
  };
  $('week-name').textContent = current ? 'This week' : `${show(week[0], { day: 'numeric', month: 'short' })} to ${show(week[6], { day: 'numeric', month: 'short' })}`;
  $('next').disabled = current;
  $('week').replaceChildren(
    el('thead', {}, el('tr', {}, el('th'), ...week.map((d) => {
      const pick = el('button', { type: 'button', disabled: d > today, ariaPressed: String(d === selected), ariaLabel: show(d, { weekday: 'long', day: 'numeric', month: 'long' }) },
        show(d, { weekday: 'short' }).slice(0, 2), el('b', { textContent: show(d, { day: 'numeric' }) }));
      pick.addEventListener('click', () => { selected = d; draw(); });
      return el('th', {}, pick);
    }), el('th', { textContent: 'Avg' }))),
    el('tbody', {}, el('tr', { className: 'scores' }, el('th', { textContent: 'Score', scope: 'row' }),
      ...scores.map((s, i) => el('td', { textContent: s ?? (week[i] > today ? '' : '–') })),
      el('td', { textContent: average(scores) })),
    ...HABITS.map((h) => {
      const all = week.map((d) => pointsOf(h.field, d));
      return el('tr', {}, el('th', { textContent: h.name, scope: 'row' }),
        ...week.map((d, i) => el('td', {}, mark(statusOf(h.field, d), all[i]))),
        el('td', { textContent: average(all) }));
    })));

  const snapshot = data.snapshot;
  const broken = Object.entries(snapshot?.sources ?? {}).filter(([, s]) => !s.ok).map(([name]) => name);
  $('synced').textContent = !snapshot ? 'Nothing synced yet'
    : `Synced ${new Date(snapshot.synced).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${broken.length ? `, but ${broken.join(' and ')} failed` : ''}`;
}

// ---------- Typing in a value ----------

const input = (label, props) => [el('label', { textContent: label, htmlFor: props.id }), el('input', { required: true, ...props })];
const choice = (label, id, checked) => el('label', { className: 'choice' }, el('input', { type: 'checkbox', id, checked }), label);
const FOOD = [['kcal', 'Calories eaten', 20000], ['protein', 'Protein (g)', 1000], ['carbs', 'Carbs (g)', 2000]];
const GOALS = [['kcalMin', 'Calories, at least'], ['kcalMax', 'Calories, at most'], ['protein', 'Protein, at least (g)'], ['carbs', 'Carbs, at least (g)']];
let editing;
/** The fields behind the open dialog that were typed in by hand. */
const typedFields = () => ({ training: ['sessions', 'rest'], food: ['kcal', 'protein', 'carbs'] }[editing] ?? [editing]).filter((f) => data.entries?.days[selected]?.[f] !== undefined);

function openEdit(habit, values) {
  editing = habit.field;
  const value = values[editing], { sessions, rest } = values, goal = goals();
  $('edit-title').textContent = `${habit.name}, ${selected === today ? 'today' : show(selected, { weekday: 'short', day: 'numeric', month: 'short' })}`;
  $('edit-fields').replaceChildren(...{
    training: () => [choice('Gym', 'e-gym', sessions.includes('gym')), choice('Bouldering', 'e-boulder', sessions.includes('boulder')), choice('Rest day', 'e-rest', rest)],
    steps: () => input('Steps', { id: 'e-value', type: 'number', min: 0, max: 200000, step: 1, value: value ?? '' }),
    food: () => [
      ...FOOD.flatMap(([key, label, max]) => input(label, { id: `e-${key}`, type: 'number', min: 0, max, step: 'any', value: values[key] ?? '', required: false })),
      el('details', {}, el('summary', { textContent: 'Change my goals' }),
        ...GOALS.flatMap(([key, label]) => input(label, { id: `g-${key}`, type: 'number', min: 1, max: 20000, step: 1, value: goal[key] })))],
    sleep: () => [
      ...input('Hours', { id: 'e-hours', type: 'number', min: 0, max: 23, step: 1, value: value == null ? '' : Math.floor(value / 60) }),
      ...input('Minutes', { id: 'e-minutes', type: 'number', min: 0, max: 59, step: 1, value: value == null ? 0 : Math.round(value % 60) })],
    wake: () => input('Woke up at', { id: 'e-value', type: 'time', value: value == null ? '' : `${pad(Math.floor(value / 60))}:${pad(value % 60)}` }),
  }[editing]());
  $('clear').hidden = !typedFields().length;
  $('edit-error').textContent = '';
  $('edit').showModal();
}

async function send(...bodies) {
  try {
    for (const body of bodies) {
      const reply = await fetch('/api/entries', { method: 'POST', body: JSON.stringify(body) });
      if (!reply.ok) throw new Error(reply.status);
      data.entries = await reply.json();
    }
    $('edit').close();
    draw();
  } catch {
    const problem = 'That didn’t save. Check your connection and try again.';
    if ($('edit').open) $('edit-error').textContent = problem;
    else { draw(); $('score-note').textContent = problem; }
  }
}

$('edit').querySelector('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const entry = (value) => ({ date: selected, field: editing, value });
  const typed = $('e-value')?.value;
  if (editing === 'training') {
    // Only what changed is saved, so a rest day still picks up a session that syncs later.
    const before = valuesFor(selected, data), rest = $('e-rest').checked;
    const sessions = [...($('e-gym').checked ? ['gym'] : []), ...($('e-boulder').checked ? ['boulder'] : [])];
    return send(
      ...(sessions.join() === before.sessions.join() ? [] : [{ date: selected, field: 'sessions', value: sessions }]),
      ...(rest === before.rest ? [] : [{ date: selected, field: 'rest', value: rest }]));
  }
  if (editing === 'steps') return send(entry(Number(typed)));
  if (editing === 'sleep') return send(entry(Number($('e-hours').value) * 60 + Number($('e-minutes').value)));
  if (editing === 'wake') return send(entry(Number(typed.slice(0, 2)) * 60 + Number(typed.slice(3, 5))));
  const before = valuesFor(selected, data);
  const changed = FOOD.map(([key]) => [key, $(`e-${key}`).value]).filter(([key, v]) => v !== '' && Number(v) !== before[key]);
  const goal = Object.fromEntries(GOALS.map(([key]) => [key, Number($(`g-${key}`).value)]));
  if (goal.kcalMin > goal.kcalMax) return $('edit-error').textContent = 'The lowest calories can’t be above the highest.';
  return send(...changed.map(([field, v]) => ({ date: selected, field, value: Number(v) })),
    ...(GOALS.some(([key]) => goal[key] !== goals()[key]) ? [{ goals: goal }] : []));
});
$('clear').addEventListener('click', () => send(...typedFields().map((field) => ({ date: selected, field, value: null }))));
$('cancel').addEventListener('click', () => $('edit').close());

// ---------- Page ----------

$('prev').addEventListener('click', () => { selected = weekOf(addDays(selected, -7))[6]; draw(); });
$('next').addEventListener('click', () => { const end = weekOf(addDays(selected, 7))[6]; selected = end > today ? today : end; draw(); });

async function start() {
  const reply = await fetch('/api/data');
  $('login').hidden = reply.status !== 401;
  if (reply.status === 401) return $('password').focus();
  if (!reply.ok) throw new Error(`Data request failed: ${reply.status}`);
  data = await reply.json();
  $('app').hidden = false;
  draw();
}
$('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  const reply = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ password: $('password').value }) });
  if (reply.ok) start();
  else $('login-error').textContent = reply.status === 401 ? 'That password is wrong. Try again.' : 'Sign-in isn’t working right now.';
});
// A phone keeps the page open for days, so refresh when it comes back.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !data || $('edit').open) return;
  const now = iso(new Date());
  if (selected === today) selected = now;
  today = now;
  start();
});
start();
