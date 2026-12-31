import { areas } from './goals.js';
import { plannedMinutes } from './domain.js';
import { duration, button } from './ui.js';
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

function comparison(days, range, totals, at) {
  if (days[0].kind === 'future') return 'Las fechas futuras todavía no cuentan para tu avance.';
  if (!totals.recorded) {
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

const weekdays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const slots = ['00–06 h', '06–12 h', '12–18 h', '18–24 h'];
const dateFull = (d) => format(d, { day: 'numeric', month: 'short', year: 'numeric' });
const rate = (b) => (b.total ? Math.round((100 * b.done) / b.total) : null);
const bucket = (name) => ({ name, total: 0, done: 0, dates: new Set() });
export function analyze(days, now, goals) {
  const totals = summarize(days);
  const byDay = weekdays.map(bucket),
    byTime = slots.map(bucket),
    byArea = new Map(),
    habits = new Map();
  let measured = 0,
    punctual = 0,
    dedicated = 0;
  let minutes = 0,
    active = 0;
  const elapsed = days.filter((d) => d.day <= now.day);
  const within = (d) => !!d && elapsed.length > 0 && d >= elapsed[0].day && d <= elapsed.at(-1).day;
  for (const d of elapsed) {
    if (d.done) active++;
    for (const i of d.items) {
      if (i.status === 'pending' && d.day === now.day && i.start_time > now.time) continue;
      const done = i.status === 'completed';
      if (done && i.real_start) {
        dedicated += i.actual_minutes || 0;
        if (i.start_time) {
          measured++;
          if (i.real_start.slice(0, 5) <= i.start_time) punctual++;
        }
      }
      const key = i.activity_id;
      if (!habits.has(key)) habits.set(key, bucket(i.title));
      const groups = [byDay[weekday(d.day) - 1], habits.get(key)];
      if (i.start_time) groups.push(byTime[Math.floor(Number(i.start_time.slice(0, 2)) / 6)]);
      for (const group of groups) {
        group.total++;
        group.done += Number(done);
        group.dates.add(d.day);
      }
      const goal = i.goal || i.linked;
      if (!goal) continue;
      const actual = done ? i.actual_minutes || 0 : 0;
      minutes += actual;
      if (!byArea.has(goal.area))
        byArea.set(goal.area, { key: goal.area, actual: 0, plan: 0, rows: new Map() });
      const area = byArea.get(goal.area);
      const id = goal.id + '/' + key;
      if (!area.rows.has(id))
        area.rows.set(id, { goalId: goal.id, title: i.title, goal: goal.title, actual: 0, plan: 0 });
      for (const row of [area, area.rows.get(id)]) {
        row.actual += actual;
        row.plan += plannedMinutes(i);
      }
    }
  }
  return {
    ...totals,
    measured,
    punctual,
    dedicated,
    minutes,
    active,
    within,
    byDay,
    byTime,
    habits: [...habits.values()],
    distribution: [...byArea.values()].sort((a, b) => b.actual - a.actual),
    finished: goals.filter((g) => within(g.finished_on)).length,
  };
}
function block(label, title) {
  const node = el('section', 'panel evoBlock');
  node.append(el('div', 'eyebrow', label), el('h2', '', title));
  return node;
}
function line(title, value, percent, color) {
  const row = el('div', 'evLine');
  const track = el('div', 'evTrack'),
    fill = el('div');
  fill.style.width = (percent || 0) + '%';
  if (color) fill.style.background = color;
  track.append(fill);
  row.append(el('span', '', title), track, el('strong', '', value));
  return row;
}
function patterns(title, groups) {
  const box = el('div');
  box.append(el('h3', '', title));
  for (const b of groups)
    box.append(line(b.name, b.total ? b.done + '/' + b.total + ' · ' + pct(rate(b)) : '—', rate(b)));
  return box;
}
function results(goals, current) {
  const node = block('Tener', 'Resultados y revisiones');
  for (const g of goals) {
    const reviews = g.reviews.filter((r) => current.within(r.day));
    if (!reviews.length && !current.within(g.finished_on)) continue;
    const box = el('details', 'outcome');
    box.open = !node.querySelector('details');
    box.append(el('summary', '', g.title));
    if (g.starting_point) box.append(el('p', '', 'Punto de partida · ' + g.starting_point));
    if (current.within(g.finished_on))
      box.append(el('strong', 'when', 'Lograda el ' + dateFull(g.finished_on)));
    const gallery = el('div', 'evGallery');
    for (const r of reviews) {
      const prev = g.reviews[g.reviews.indexOf(r) - 1];
      const item = el('article');
      item.append(
        el('strong', '', dateFull(r.day)),
        el(
          'small',
          '',
          duration(r.minutes) +
            ' acumulados' +
            (prev ? ' · ' + duration(r.minutes - prev.minutes) + ' desde la anterior' : ''),
        ),
      );
      if (r.photo?.startsWith('data:image/jpeg;base64,')) {
        const img = el('img', 'reviewPhoto');
        img.src = r.photo;
        img.alt = 'Revisión del ' + dateFull(r.day);
        img.loading = 'lazy';
        item.append(img);
      }
      item.append(el('p', '', r.reflection));
      for (const m of r.indicators || []) {
        if (!m?.name || !Number.isFinite(m.value)) continue;
        const last = prev?.indicators?.find((x) => x?.name === m.name);
        item.append(el('strong', 'when', m.name + ' · ' + (last ? last.value + ' → ' : '') + m.value));
      }
      gallery.append(item);
    }
    box.append(gallery);
    node.append(box);
  }
  if (!node.querySelector('details'))
    node.append(
      el(
        'p',
        '',
        'Sin revisiones ni metas logradas en estas fechas. En Metas, elige Revisar avance para documentar tus resultados.',
      ),
    );
  return node;
}
export function renderStats(day, range, at, onDay, now, goals, notes) {
  const days = dates(day, range, at);
  const current = analyze(days, now, goals);
  const end = shift(days[0].day, -1);
  const start = range === 'month' ? end.slice(0, 8) + '01' : shift(days[0].day, -days.length);
  const previous = daysBetween(start, end, at);
  const elapsed = days.filter((d) => d.day <= now.day);
  const before = analyze(
    elapsed.length < days.length ? previous.slice(0, elapsed.length) : previous,
    now,
    goals,
  );
  for (const b of $('range').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(b.dataset.days === range));
  $('period').textContent = periodTitle(days);
  const metrics = [
    ['Cumplimiento', 'percent', pct],
    ['Tiempo en metas', 'minutes', duration],
    ['Días activos', 'active', String],
    ['Completadas', 'done', String],
    ['Metas logradas', 'finished', String],
  ];
  $('metrics').replaceChildren(
    ...metrics.map(([label, key, show]) => {
      const div = el('div');
      const compare = before.recorded && current.recorded;
      const delta = current[key] - before[key];
      const diff =
        (delta > 0 ? '+' : delta < 0 ? '−' : '') +
        (key === 'minutes' ? duration(Math.abs(delta)) : Math.abs(delta) + (key === 'percent' ? ' pts' : ''));
      div.append(
        el('small', '', label),
        el('strong', '', elapsed.length ? show(current[key]) : '—'),
        el('small', 'evDelta', compare ? diff + ' vs. anterior' : 'Sin comparación'),
      );
      return div;
    }),
  );
  const insight = $('insights');
  insight.replaceChildren(
    el('h3', '', range === '7' ? 'Tu semana en perspectiva' : 'Tu periodo en perspectiva'),
  );
  $('comparison').textContent = comparison(days, range, current, at);
  const top = current.distribution[0];
  if (top?.actual)
    insight.append(
      el(
        'p',
        '',
        'La mayor inversión fue en ' +
          areas[top.key][0] +
          ' · ' +
          duration(top.actual) +
          ' de ' +
          duration(current.minutes) +
          '.',
      ),
    );
  const recurring = current.habits.filter((h) => h.dates.size >= 3).sort((a, b) => rate(a) - rate(b));
  const low = recurring[0],
    high = recurring.at(-1);
  if (high && high.done === high.total)
    insight.append(el('p', '', 'Completaste «' + high.name + '» las ' + high.total + ' veces que tocaba.'));
  if (low && low.total - low.done >= 2)
    insight.append(
      el(
        'p',
        '',
        'Quedaron sin completar ' +
          (low.total - low.done) +
          ' de ' +
          low.total +
          ' sesiones de «' +
          low.name +
          '». ¿Qué cambiarías en tu rutina?',
      ),
    );
  const ser = block('Ser', 'Constancia y horarios');
  const grid = el('div', 'evGrid');
  grid.append(patterns('Por día', current.byDay), patterns('Por hora programada · CDMX', current.byTime));
  const times = current.byTime.filter((t) => t.dates.size >= 3).sort((a, b) => rate(b) - rate(a));
  ser.append(
    grid,
    el('p', 'caption', 'Completadas sobre evaluables. El horario corresponde al inicio previsto.'),
  );
  if (times.length >= 2 && rate(times[0]) > rate(times[1]))
    ser.append(
      el(
        'p',
        '',
        'Entre las franjas con al menos tres días registrados, tu mayor cumplimiento fue de ' +
          times[0].name +
          ' (' +
          pct(rate(times[0])) +
          ').',
      ),
    );
  if (elapsed.length > 7) {
    const weeks = el('div', 'outcome');
    weeks.append(el('h3', '', 'Tendencia por bloques de 7 días'));
    for (let i = 0; i < elapsed.length; i += 7) {
      const section = elapsed.slice(i, i + 7);
      const result = summarize(section);
      weeks.append(
        line(
          dateLabel(section[0].day) + ' – ' + dateLabel(section.at(-1).day),
          pct(result.percent),
          result.percent,
        ),
      );
    }
    ser.append(weeks);
  }
  const journal = elapsed.filter((d) => notes[d.day]?.trim());
  if (journal.length) {
    const diary = el('details', 'outcome');
    diary.append(el('summary', '', 'Reflexiones del diario · ' + journal.length));
    for (const d of journal.reverse())
      diary.append(
        button(dateFull(d.day), 'practiceLink', () => onDay(d.day)),
        el('p', '', notes[d.day]),
      );
    ser.append(diary);
  }
  const work = block('Hacer', 'Tiempo por área');
  work.append(
    el(
      'p',
      '',
      'Abre un área para ver sus metas y actividades. Las barras indican la proporción del tiempo registrado.',
    ),
  );
  const emptyAreas = new Set(
    goals
      .filter(
        (g) =>
          g.started_on && g.started_on <= days.at(-1).day && (!g.finished_on || g.finished_on >= days[0].day),
      )
      .map((g) => g.area),
  );
  for (const a of current.distribution) {
    emptyAreas.delete(a.key);
    const [name, , color] = areas[a.key];
    const box = el('details', 'outcome'),
      heading = el('summary');
    heading.append(
      line(name, duration(a.actual), current.minutes ? (100 * a.actual) / current.minutes : 0, color),
    );
    box.append(
      heading,
      el('small', '', 'Plan conocido · ' + duration(a.plan) + '    /    Registrado · ' + duration(a.actual)),
    );
    for (const row of a.rows.values())
      box.append(
        el(
          'p',
          '',
          row.goal +
            ' · ' +
            row.title +
            ' — ' +
            duration(row.actual) +
            ' registrados / ' +
            duration(row.plan) +
            ' previstos',
        ),
      );
    const shown = new Set([...a.rows.values()].map((r) => r.goalId));
    for (const g of goals)
      if (
        !shown.has(g.id) &&
        g.area === a.key &&
        g.started_on &&
        g.started_on <= days.at(-1).day &&
        (!g.finished_on || g.finished_on >= days[0].day)
      )
        box.append(el('p', '', g.title + ' · 0 min'));
    work.append(box);
  }
  for (const key of emptyAreas) {
    const box = el('details', 'outcome'),
      heading = el('summary');
    heading.append(line(areas[key][0], '0 min', 0));
    box.append(heading);
    for (const g of goals.filter(
      (g) =>
        g.area === key &&
        g.started_on &&
        g.started_on <= days.at(-1).day &&
        (!g.finished_on || g.finished_on >= days[0].day),
    ))
      box.append(el('p', '', g.title + ' · Sin registro en el periodo'));
    work.append(box);
  }
  if (!current.distribution.length && !emptyAreas.size)
    work.append(el('p', '', 'Sin actividades evaluables vinculadas a metas en este periodo.'));
  work.append(
    el(
      'p',
      'caption',
      'Solo se incluyen actividades vinculadas con registro. El plan suma duraciones disponibles. Al marcar una actividad se usa la duración prevista salvo que la corrijas.',
    ),
  );
  const timing = block('Horario real', 'Puntualidad y dedicación');
  timing.append(
    el(
      'h3',
      '',
      current.measured
        ? Math.round((100 * current.punctual) / current.measured) +
            '% a tiempo · ' +
            current.punctual +
            ' de ' +
            current.measured
        : 'Sin inicios para comparar',
    ),
    el('p', '', duration(current.dedicated) + ' con horario real'),
    el(
      'small',
      '',
      'Cuenta como puntual empezar antes o a la hora prevista. Solo se incluyen sesiones con horario real. La puntualidad no cambia tu cumplimiento.',
    ),
  );
  $('evolution').replaceChildren(timing, ser, work, results(goals, current));
  $('chart').replaceChildren(bars(days, onDay));
  $('details').replaceChildren(el('small', '', 'Selecciona una barra para consultar el día.'));
  renderPillars(days);
}
