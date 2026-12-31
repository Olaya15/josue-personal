import { shift, weekday, summarize } from './domain.js';
import { $, el, format, weekLabels } from './ui.js';

const kinds = {
  missing: 'Sin registro',
  rest: 'Descanso',
  waiting: 'Aún sin evaluar',
  future: 'Fecha futura',
};
const dateLabel = (day) => format(day, { day: 'numeric', month: 'short' });
const pct = (value) => (value == null ? '—' : value + '%');
const daysBetween = (first, last, at) => {
  const days = [];
  for (let day = first; day <= last; day = shift(day, 1)) days.push(at(day));
  return days;
};

function dates(day, range, at) {
  if (range !== 'month') return daysBetween(shift(day, 1 - Number(range)), day, at);
  const start = day.slice(0, 8) + '01';
  const nextMonth = shift(start, 31).slice(0, 8) + '01';
  return daysBetween(start, shift(nextMonth, -1), at);
}

function periodTitle(days) {
  const start = days[0].day,
    end = days.at(-1).day;
  if (start === end) return dateLabel(start) + ' ' + start.slice(0, 4);
  const first = start.slice(0, 7) === end.slice(0, 7) ? Number(start.slice(-2)) : dateLabel(start);
  const year = start.slice(0, 4) === end.slice(0, 4) ? '' : ' ' + start.slice(0, 4);
  return first + year + ' – ' + dateLabel(end) + ' ' + end.slice(0, 4);
}

function describeDay(item) {
  const status = kinds[item.kind] ?? pct(item.percent) + ' · ' + item.done + ' de ' + item.total;
  return dateLabel(item.day) + ' · ' + status;
}

function dayButton(item, onDay, css) {
  const button = el('button', css);
  button.type = 'button';
  button.title = describeDay(item);
  button.setAttribute('aria-label', 'Abrir ' + button.title);
  button.addEventListener('click', () => onDay(item.day));
  return button;
}

// Large periods use the calendar below as the touch target. The dense bars
// are a compact overview, with no built-in assumption about missing days.
function bars(days, onDay, mini = false) {
  const dense = days.length > 7;
  const chart = el('div', 'statBars' + (dense ? ' dense' : ''));
  days.forEach((item, i) => {
    const bar = dense ? el('div', 'statBar') : dayButton(item, onDay, 'statBar');
    const track = el('span', 'statTrack');
    if (item.percent != null) {
      const fill = el('span');
      fill.style.height = item.percent + '%';
      track.append(fill);
    } else {
      track.classList.add('noScore');
    }
    if (item.percent === 100) bar.classList.add('full');
    if (!dense) bar.append(el('strong', '', pct(item.percent)));
    const name = weekLabels[weekday(item.day) - 1];
    let label = mini ? name : name + ' ' + Number(item.day.slice(-2));
    if (dense) {
      bar.title = describeDay(item);
      const tick = (i % 7 === 0 && i < days.length - 3) || i === days.length - 1;
      label = tick ? item.day.slice(-2) : '';
    }
    bar.append(track, el('small', '', label));
    chart.append(bar);
  });
  if (!dense) return chart;
  const trend = el('div', 'statTrend');
  trend.setAttribute('aria-hidden', 'true');
  const axis = el('div', 'statAxis');
  for (const level of ['100%', '50%', '0%']) axis.append(el('small', '', level));
  trend.append(axis, chart);
  return trend;
}

export function renderMini(day, at, onDay) {
  $('miniChart').replaceChildren(bars(dates(day, '7', at), onDay, true));
}

function calendar(days, selected, onDay) {
  const grid = el('div', 'statGrid');
  weekLabels.forEach((name) => grid.append(el('small', '', name)));
  for (const item of days) {
    const button = dayButton(item, onDay, 'statCell');
    if (item === days[0]) button.style.gridColumnStart = weekday(item.day);
    if (item.day === selected) button.setAttribute('aria-current', 'date');
    if (item.percent == null) button.classList.add('noScore');
    else button.style.setProperty('--shade', 0.07 + (0.22 * item.percent) / 100);
    button.append(el('strong', '', Number(item.day.slice(-2))), el('small', '', pct(item.percent)));
    grid.append(button);
  }
  return grid;
}

function comparison(days, range, totals, at) {
  if (days[0].kind === 'future') return 'Las fechas futuras todavía no cuentan para tu avance.';
  if (!totals.recorded) {
    if (days.some((d) => d.skipped))
      return 'Las actividades omitidas no reducen tu avance. Aún no hay actividades evaluables.';
    return 'Aún no hay actividades evaluables. El avance aparecerá al iniciar o completar una actividad.';
  }
  const last = shift(days[0].day, -1);
  const first = range === 'month' ? last.slice(0, 8) + '01' : shift(days[0].day, -days.length);
  // Compare a partial period with the corresponding part of the prior one.
  const elapsed = days.filter((d) => d.kind !== 'future').length;
  const cutoff = shift(first, elapsed - 1);
  const previous = daysBetween(first, elapsed < days.length && cutoff < last ? cutoff : last, at);
  const before = summarize(previous);
  const count = (n) => (n === 1 ? '1 día' : n + ' días');
  const current =
    'Completaste ' +
    totals.done +
    ' de ' +
    totals.total +
    ' en ' +
    count(totals.recorded) +
    ' con datos evaluables. ';
  const reference = 'Periodo anterior (' + periodTitle(previous) + ') · ';
  return (
    current +
    reference +
    (before.recorded
      ? pct(before.percent) + ' en ' + count(before.recorded) + '.'
      : 'Sin datos para comparar.')
  );
}

function renderPillars(days) {
  const panel = $('pillars');
  const counts = new Map();
  let tagged = 0;
  for (const { items } of days) {
    for (const item of items) {
      if (item.status !== 'completed' || !item.pillars.length) continue;
      tagged++;
      for (const name of item.pillars) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  panel.replaceChildren();
  panel.hidden = !tagged;
  if (!tagged) return;
  panel.append(el('h3', '', 'Completadas por pilar'));
  for (const [name, count] of [...counts].sort((a, b) => b[1] - a[1])) {
    const row = el('div', 'statPillar');
    const track = el('span');
    const fill = el('span');
    fill.style.width = (count * 100) / tagged + '%';
    track.append(fill);
    row.append(el('strong', '', name), track, el('small', '', count + ' de ' + tagged));
    panel.append(row);
  }
  panel.append(
    el(
      'p',
      'caption',
      'Solo se incluyen actividades con pilar. Una misma actividad puede contribuir a varios.',
    ),
  );
}

export function renderStats(day, range, at, onDay) {
  const days = dates(day, range, at);
  const totals = summarize(days);
  for (const button of $('range').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.days === range));
  }
  $('period').textContent = periodTitle(days);
  const metrics = [
    ['Avance', pct(totals.percent)],
    ['Completadas', totals.done],
    [
      'Sin completar',
      totals.pending + days.reduce((n, d) => n + d.items.filter((i) => i.status === 'missed').length, 0),
    ],
    ['Omitidas', totals.skipped],
  ];
  $('metrics').replaceChildren(
    ...metrics.map(([label, value]) => {
      const metric = el('div');
      metric.append(el('small', '', label), el('strong', '', value));
      return metric;
    }),
  );
  $('chart').replaceChildren(bars(days, onDay));
  $('comparison').textContent = comparison(days, range, totals, at);
  const details = $('details');
  details.replaceChildren();
  if (days.length > 7) details.append(el('h3', '', 'Avance por día'), calendar(days, day, onDay));
  details.append(
    el(
      'p',
      'caption',
      'Toca una fecha para ver su agenda. El guion indica que no hay porcentaje disponible.',
    ),
  );
  renderPillars(days);
}
