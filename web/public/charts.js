import { dateRange, liftHistory, mean, muscleSets, rolling, weeklyChange } from './stats.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const svg = (tag, attrs = {}, text) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
};

let data, dates, cursor, shown = 12;
let range = Number(localStorage.range ?? 90);
let unit = localStorage.unit ?? 'kg';

const num = (v, digits = 0) => v.toLocaleString('en', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const hm = (min) => `${Math.floor(Math.round(min) / 60)} h ${String(Math.round(min) % 60).padStart(2, '0')}`;
const kilos = (kg, digits = 1) => `${num(unit === 'lb' ? kg * 2.20462 : kg, digits)} ${unit}`;
const load = (kg) => (unit === 'lb' ? Math.round(kg * 2.20462) : +kg.toFixed(2));
const day = (iso, options = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${iso}T12:00`).toLocaleDateString('en-GB', options);
const field = (name) => dates.map((d) => data.days[d]?.[name] ?? null);
// Walks and false starts stay in the session list, but don't count as training.
const training = () => data.activities.filter((a) => a.type !== 'walking' && a.minutes >= 5);
// A week needs at least 4 readings before the summary says anything about it.
const weekMean = (values) => (values.filter((v) => v != null).length >= 4 ? mean(values) : null);
const sentence = (text) => text[0].toUpperCase() + text.slice(1);

// ---------- Summary ----------

function drawSummary() {
  const sessions = [...data.workouts, ...training()];
  const count = (list) => sessions.filter((s) => list.includes(s.date)).length;
  const week = count(dates.slice(-7)), usual = (count(dates.slice(0, -7)) / (dates.length - 7)) * 7;
  const versus = (values) => [weekMean(values.slice(-7)), mean(values.slice(0, -7))];

  const headline = [`${week} ${week === 1 ? 'session' : 'sessions'} in the last 7 days`];
  const [sleepNow, sleepUsual] = versus(field('sleep'));
  if (sleepNow != null && sleepUsual != null) {
    const gap = Math.round(sleepNow - sleepUsual);
    headline.push(gap <= -15 ? `sleep is ${-gap} min short` : gap >= 15 ? `sleep is up ${gap} min` : 'sleep is steady');
  }
  $('headline').textContent = `${headline.join(', ')}.`;

  const detail = [`Your usual week has ${num(usual, 1)} sessions.`];
  const hrv = weekMean(field('hrv').slice(-7)), low = field('hrvLow').findLast((v) => v), high = field('hrvHigh').findLast((v) => v);
  if (hrv != null && low && high) {
    const place = hrv < low ? 'below' : hrv > high ? 'above' : 'inside';
    detail.push(`HRV averaged ${num(hrv)} ms this week, ${place} Garmin's normal range for you.`);
  }
  const nights = field('sleep').slice(-7).filter((v) => v != null).length;
  if (nights < 4) detail.push(`Your watch recorded sleep on ${nights} of the last 7 nights, too few to call a trend.`);
  const change = weeklyChange(field('weight').slice(-28));
  if (change != null) {
    detail.push(Math.abs(change) < 0.1 ? 'Weight is holding steady over four weeks.'
      : `Weight is ${change < 0 ? 'falling' : 'rising'} by about ${kilos(Math.abs(change), 1)} a week.`);
  }
  // Today's food log is still being filled in, so it's left out.
  const protein = weekMean(field('protein').slice(-8, -1)), goal = field('proteinGoal').findLast((v) => v);
  if (protein != null) detail.push(`Protein averaged ${num(protein)} g a day${goal ? ` against a ${num(goal)} g goal` : ''}.`);
  $('detail').textContent = detail.join(' ');

  const latest = [
    ['Readiness', 'readiness', (v) => num(v), 'out of 100'],
    ['Sleep', 'sleep', hm, null],
    ['HRV', 'hrv', (v) => `${num(v)} ms`, null],
    ['Resting heart rate', 'rhr', (v) => `${num(v)} bpm`, null],
    ['Weight', 'weight', (v) => kilos(v), null],
  ];
  $('latest').replaceChildren(...latest.flatMap(([name, key, show, sub]) => {
    const values = field(key), at = values.findLastIndex((v) => v != null);
    if (at < 0) return [];
    const when = at === dates.length - 1 ? 'today' : at === dates.length - 2 ? 'yesterday' : day(dates[at], { day: 'numeric', month: 'short' });
    return el('div', {}, el('dt', { textContent: name }),
      el('dd', { className: 'value', textContent: show(values[at]) }),
      el('dd', { className: 'sub', textContent: sub ? `${sub}, ${when}` : `${sentence(when)}, avg ${show(mean(values))}` }));
  }));
}

// ---------- Timeline ----------

const HEIGHT = 56;

function lanes() {
  const minutes = (list) => dates.map((d) => list.filter((s) => s.date === d).reduce((t, s) => t + s.minutes, 0) || null);
  const lift = minutes(data.workouts), cardio = minutes(training());
  return [
    { name: 'Training', kind: 'stack', values: lift.map((v, i) => (v || cardio[i] ? (v ?? 0) + (cardio[i] ?? 0) : null)), parts: [[lift, '--lift', 'Lifting'], [cardio, '--cardio', 'Other']], show: (v) => `${num(v)} min`, none: 'Rest day' },
    { name: 'Sleep', kind: 'bars', values: field('sleep'), show: hm },
    { name: 'HRV', kind: 'line', values: field('hrv'), band: [field('hrvLow'), field('hrvHigh')], show: (v) => `${num(v)} ms` },
    { name: 'Resting heart rate', kind: 'line', values: field('rhr'), show: (v) => `${num(v)} bpm` },
    { name: 'Weight', kind: 'trend', values: field('weight'), show: (v) => kilos(v) },
    { name: 'Calories', kind: 'bars', values: field('kcal'), goal: field('kcalGoal').findLast((v) => v), show: (v) => `${num(v)} kcal` },
    { name: 'Protein', kind: 'bars', values: field('protein'), goal: field('proteinGoal').findLast((v) => v), show: (v) => `${num(v)} g` },
    { name: 'Steps', kind: 'bars', values: field('steps'), show: (v) => num(v) },
  ];
}

const path = (points) => points.reduce((d, p) => (p ? `${d}${d.endsWith(' ') || !d ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}` : `${d} `), '');

function drawLane(lane, width) {
  const root = svg('svg', { height: HEIGHT, 'aria-hidden': 'true' });
  const slot = width / dates.length, x = (i) => (i + 0.5) * slot;
  const real = lane.values.filter((v) => v != null);
  const bars = lane.kind === 'bars' || lane.kind === 'stack';
  const all = [...real, ...(lane.goal ? [lane.goal] : []), ...(lane.band ? lane.band.flat().filter((v) => v != null) : [])];
  const min = bars ? 0 : Math.min(...all), max = Math.max(...all);
  const pad = bars ? 0 : (max - min || 1) * 0.12;
  const y = (v) => HEIGHT - 2 - ((v - min + pad) / (max - min + pad * 2 || 1)) * (HEIGHT - 6);

  if (bars) {
    const w = Math.min(24, Math.max(1, slot - (slot > 5 ? 2 : 0.6)));
    const parts = lane.parts ?? [[lane.values, '--body']];
    dates.forEach((_, i) => {
      let base = 0;
      for (const [values, color] of parts) {
        const v = values[i];
        if (!v) continue;
        const top = y(base + v), bottom = y(base) - (base ? 2 : 0), r = Math.min(4, w / 2, bottom - top);
        root.append(svg('path', { d: `M${x(i) - w / 2},${bottom}V${top + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${bottom}z`, fill: `var(${color})` }));
        base += v;
      }
    });
  } else {
    if (lane.band) {
      const [low, high] = lane.band;
      const at = dates.map((_, i) => i).filter((i) => low[i] != null && high[i] != null);
      if (at.length) root.append(svg('path', { d: `M${at.map((i) => `${x(i)},${y(high[i])}`).join('L')}L${at.toReversed().map((i) => `${x(i)},${y(low[i])}`).join('L')}z`, fill: 'var(--body)', opacity: 0.13 }));
    }
    if (lane.kind === 'trend') {
      lane.values.forEach((v, i) => v != null && root.append(svg('circle', { cx: x(i), cy: y(v), r: 1.8, fill: 'var(--body)', opacity: 0.45 })));
    }
    const line = lane.kind === 'trend' ? rolling(lane.values, 7) : lane.values;
    line.forEach((v, i) => {
      if (v != null && line[i - 1] == null && line[i + 1] == null) root.append(svg('circle', { cx: x(i), cy: y(v), r: 2, fill: 'var(--body)' }));
    });
    root.append(svg('path', { d: path(line.map((v, i) => (v == null ? null : [x(i), y(v)]))), fill: 'none', stroke: 'var(--body)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }
  if (lane.goal) root.append(svg('line', { class: 'goal', x1: 0, x2: width, y1: y(lane.goal), y2: y(lane.goal) }));
  const cross = svg('line', { class: 'cross', y1: -9, y2: HEIGHT + 9 });
  root.append(cross);
  return { root, cross, x };
}

let drawn = [];

function drawTimeline() {
  const box = $('timeline'), all = lanes();
  const used = all.filter((l) => l.values.some((v) => v != null));
  const wide = matchMedia('(min-width: 761px)').matches;
  const width = box.clientWidth - (wide ? 166 : 0);
  box.replaceChildren();
  drawn = used.map((lane) => {
    const chart = drawLane(lane, width), now = el('div', { className: 'now' });
    const name = el('div', { className: 'name' });
    if (lane.parts) {
      lane.parts.forEach(([, color, label]) => {
        const key = el('span', { className: 'key' });
        key.style.background = `var(${color})`;
        name.append(el('span', { className: 'part' }, key, label));
      });
    } else name.textContent = lane.name + (lane.goal ? `, goal ${num(lane.goal)}` : '');
    const chartBox = el('div', { className: 'chart' });
    chartBox.append(chart.root);
    box.append(el('div', { className: 'lane' }, el('div', { className: 'label' }, name, now), chartBox));
    return { ...lane, ...chart, now };
  });

  const axis = svg('svg', { height: 18, 'aria-hidden': 'true' });
  const step = Math.ceil(dates.length / Math.max(2, Math.floor(width / 90)));
  for (let i = 0; i < dates.length; i += step) {
    axis.append(svg('text', { x: ((i + 0.5) * width) / dates.length, y: 13 }, day(dates[i], { day: 'numeric', month: 'short' })));
  }
  box.append(el('div', { className: 'lane dates' }, el('div', { className: 'label' }), el('div', {}, axis)));
  resetCursor();

  const absent = all.filter((l) => !used.includes(l)).map((l) => l.name.toLowerCase());
  $('no-data').textContent = absent.length ? `No data in this period: ${absent.join(', ')}.` : '';

  const cell = (l, i) => (l.values[i] == null ? '' : l.show(l.values[i]));
  $('table').replaceChildren(el('table', {},
    el('thead', {}, el('tr', {}, ...['Day', ...used.map((l) => l.name)].map((t) => el('th', { textContent: t })))),
    el('tbody', {}, ...dates.map((d, i) => el('tr', {}, el('td', { textContent: day(d) }), ...used.map((l) => el('td', { textContent: cell(l, i) })))).reverse())));
}

/** Rest on the latest day that has any data. */
function resetCursor() {
  moveCursor(dates.findLastIndex((_, i) => drawn.some((l) => l.values[i] != null)));
}

function moveCursor(i) {
  cursor = Math.max(0, Math.min(dates.length - 1, i));
  $('cursor-date').textContent = cursor === dates.length - 1 ? `Today, ${day(dates[cursor])}` : day(dates[cursor]);
  for (const l of drawn) {
    l.cross.setAttribute('x1', l.x(cursor));
    l.cross.setAttribute('x2', l.x(cursor));
    const v = l.values[cursor];
    l.now.textContent = v == null ? l.none ?? 'No entry' : l.show(v);
  }
}

$('timeline').addEventListener('pointermove', (e) => {
  const chart = $('timeline').querySelector('.chart')?.getBoundingClientRect();
  if (chart) moveCursor(Math.floor(((e.clientX - chart.left) / chart.width) * dates.length));
});
$('timeline').addEventListener('pointerleave', resetCursor);
$('timeline').addEventListener('keydown', (e) => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (step) { e.preventDefault(); moveCursor(cursor + step); }
});

// ---------- Strength ----------

function drawStrength() {
  const inRange = data.workouts.filter((w) => dates.includes(w.date));
  const names = [...new Set(inRange.flatMap((w) => w.exercises.map((e) => e.name)))]
    .map((name) => ({ name, n: liftHistory(inRange, name).length }))
    .filter((e) => e.n > 1).sort((a, b) => b.n - a.n);
  $('strength').hidden = !names.length;
  if (!names.length) return;
  const select = $('exercise');
  const chosen = names.find((n) => n.name === (select.value || localStorage.exercise)) ?? names[0];
  select.replaceChildren(...names.map((n) => el('option', { value: n.name, textContent: n.name, selected: n === chosen })));
  drawLift(liftHistory(inRange, chosen.name));

  const rows = muscleSets(inRange, dates), top = Math.max(...rows.flatMap((r) => [r.now, r.usual]), 1);
  $('muscles').replaceChildren(...rows.map((r) => {
    const fill = el('div', { className: 'fill' }), usual = el('div', { className: 'usual' });
    fill.style.width = `${(r.now / top) * 100}%`;
    usual.style.left = `calc(${(r.usual / top) * 100}% - 1px)`;
    return el('div', { className: 'muscle', title: `${r.now} sets, usually ${num(r.usual, 1)} a week` },
      el('span', { textContent: sentence(r.muscle.replaceAll('_', ' ')) }), el('div', { className: 'track' }, fill, usual), el('b', { textContent: r.now }));
  }));
}

function drawLift(points) {
  const box = $('lift'), width = box.clientWidth, height = 210, left = 40, bottom = 24;
  const f = unit === 'lb' ? 2.20462 : 1, values = points.map((p) => p.max * f);
  const step = [1, 2.5, 5, 10, 20, 50].find((s) => (Math.max(...values) - Math.min(...values)) / s <= 4) ?? 100;
  const lo = Math.floor(Math.min(...values) / step) * step, hi = Math.max(lo + step, Math.ceil(Math.max(...values) / step) * step);
  const x = (p) => left + 6 + (dates.indexOf(p.date) / (dates.length - 1)) * (width - left - 14);
  const y = (v) => 8 + (1 - (v - lo) / (hi - lo)) * (height - bottom - 8);
  const root = svg('svg', { height, role: 'img', 'aria-label': `Estimated one-rep max from ${kilos(points[0].max, 0)} to ${kilos(points.at(-1).max, 0)}` });
  for (let v = lo; v <= hi + 1e-9; v += step) {
    root.append(svg('line', { class: 'grid', x1: left, x2: width, y1: y(v), y2: y(v) }), svg('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, +v.toFixed(1)));
  }
  root.append(
    svg('text', { x: left, y: height - 4 }, day(dates[0], { day: 'numeric', month: 'short' })),
    svg('text', { x: width, y: height - 4, 'text-anchor': 'end' }, 'Today'),
    svg('path', { d: path(points.map((p, i) => [x(p), y(values[i])])), fill: 'none', stroke: 'var(--lift)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  const dot = svg('circle', { r: 5, fill: 'var(--lift)', stroke: 'var(--bg)', 'stroke-width': 2 });
  root.append(dot);
  const pick = (i) => {
    const p = points[i];
    dot.setAttribute('cx', x(p));
    dot.setAttribute('cy', y(values[i]));
    $('lift-read').textContent = `${day(p.date)}: about ${kilos(p.max, 0)}, from ${load(p.kg)} ${unit} for ${p.reps} ${p.reps === 1 ? 'rep' : 'reps'}`;
  };
  pick(points.length - 1);
  root.addEventListener('pointermove', (e) => {
    const at = e.clientX - root.getBoundingClientRect().left;
    pick(points.reduce((best, p, i) => (Math.abs(x(p) - at) < Math.abs(x(points[best]) - at) ? i : best), 0));
  });
  root.addEventListener('pointerleave', () => pick(points.length - 1));
  box.replaceChildren(root);
}

// ---------- Sessions ----------

function setText(s) {
  const reps = s.reps != null ? (s.kg ? `${load(s.kg)} × ${s.reps}` : `${s.reps} reps`) : s.m ? `${num(s.m)} m` : s.s ? `${num(s.s)} s` : '';
  return s.type === 'warmup' ? `${reps} warmup` : reps;
}

function drawSessions() {
  const all = [...data.workouts, ...data.activities].sort((a, b) => b.start.slice(0, 19).localeCompare(a.start.slice(0, 19)));
  $('more').hidden = all.length <= shown;
  $('sessions').replaceChildren(...all.slice(0, shown).map((s) => {
    const volume = s.exercises?.flatMap((e) => e.sets).filter((x) => x.type !== 'warmup').reduce((t, x) => t + (x.kg ?? 0) * (x.reps ?? 0), 0);
    const facts = [s.km && `${num(s.km, 1)} km`, `${num(s.minutes)} min`, volume && kilos(volume, 0), s.hr && `${num(s.hr)} bpm`].filter(Boolean).join(', ');
    const row = [el('span', { className: 'when', textContent: day(s.date) }), el('strong', { textContent: s.title }), el('span', { className: 'facts', textContent: facts })];
    if (!s.exercises) return el('div', { className: 'session' }, el('div', { className: 'row' }, ...row));
    return el('details', { className: 'session' }, el('summary', {}, ...row),
      el('ul', {}, ...s.exercises.map((e) => el('li', {}, `${e.name} `, el('span', { textContent: e.sets.map(setText).filter(Boolean).join(', ') })))));
  }));
}

// ---------- Page ----------

function drawStatus() {
  const box = $('status');
  const hours = (Date.now() - new Date(data.synced)) / 3600000;
  const ago = hours < 1 ? 'less than an hour ago' : hours < 36 ? `${Math.round(hours)} h ago` : `${Math.round(hours / 24)} days ago`;
  box.replaceChildren(data.demo ? 'Sample data, not yours yet' : `Synced ${ago}`);
  for (const [name, s] of Object.entries(data.sources)) {
    if (!s.ok) box.append(' ', el('span', { className: 'bad', textContent: `${sentence(name)} didn't sync${s.last ? `, last worked ${day(s.last.slice(0, 10))}` : ''}.` }));
  }
}

function draw() {
  dates = dateRange(range);
  drawStatus();
  drawSummary();
  drawTimeline();
  drawStrength();
  drawSessions();
}

async function start() {
  const reply = await fetch('/api/data');
  if (reply.status === 401) return location.replace('/');
  if (!reply.ok) throw new Error(`Data request failed: ${reply.status}`);
  data = (await reply.json()).snapshot;
  $('app').hidden = false;
  if (!data) {
    $('app').replaceChildren(el('h1', { id: 'headline', textContent: 'No data yet.' }), el('p', { id: 'detail', textContent: 'Run the sync on your PC, then reload this page.' }));
    return;
  }
  document.querySelector(`[name=range][value="${range}"]`).checked = true;
  document.querySelector(`[name=unit][value="${unit}"]`).checked = true;
  draw();
  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; draw(); } });
}

$('range').addEventListener('change', (e) => { range = Number(localStorage.range = e.target.value); draw(); });
$('unit').addEventListener('change', (e) => { unit = localStorage.unit = e.target.value; draw(); });
$('exercise').addEventListener('change', (e) => { localStorage.exercise = e.target.value; drawStrength(); });
$('more').addEventListener('click', () => { shown += 20; drawSessions(); });
start();
