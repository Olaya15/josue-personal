import { dayClock, plannedMinutes, weekStart, shift, summarize } from './domain.js';

export const $ = (id) => document.getElementById(id);
export const weekLabels = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
export const pillars = [
  'BODY',
  'WEALTH',
  'TECH',
  'PRESENCE',
  'LANGUAGES',
  'MIND',
  'DISCIPLINE',
  'INNER SELF',
  'ART',
];

const paths = {
  goals: 'M2 20 12 4l10 16H2Zm6-1 4-7 2 3 1-1 4 6',
  year: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
  body: 'M3 12h4l3-7 4 14 3-7h4M2 6v12m20-12v12',
  wealth: 'M3 7h18v13H3zM3 7l14-4v4m4 4h-6v5h6',
  tech: 'M3 4h18v13H3zM7 21h10m-5-4v4m-3-13-3 3 3 3m6-6 3 3-3 3',
  presence: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  languages: 'M2 5h12M8 2v3m3 0c0 5-4 10-9 12M5 9l6 6m1 6 5-12 5 12m-8-4h6',
  mind: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  discipline: 'M21 12a9 9 0 1 1-9-9M12 7a5 5 0 1 0 5 5m-5 0 9-9m-5 0v5h5',
  inner: 'M12 21Q2 20 2 9q10 1 10 12Zm0 0q10-1 10-12-10 1-10 12ZM8 10l4-7 4 7',
  art: 'M4 17 17 4l3 3L7 20H4zM14 7l3 3M4 20h16',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5 M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  eye: 'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  calendar: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2',
  repeat: 'M3 12V9a3 3 0 0 1 3-3h14m-4-4 4 4-4 4m5 2v3a3 3 0 0 1-3 3H4m4-4-4 4 4 4',
  chart: 'M4 20v-6m5 6V8m6 12V11m5 9V3',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  logout: 'M10 4H4v16h6m-1-8h13m-5-5 5 5-5 5',
  refresh: 'M20 4v6h-6m-10 10v-6h6M4 9a8.5 8.5 0 0 1 16 1M4 14a8.5 8.5 0 0 0 16 1',
  arrow: 'M3 12h18m-7-7 7 7-7 7',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  plus: 'M12 4v16M4 12h16',
  x: 'M5 5l14 14M5 19 19 5',
  edit: 'm4 16 12-12 4 4L8 20l-5 1zM13 7l4 4',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  check: 'm5 12 5 5 9-10',
  clock: 'M12 6v6l4 2m5-2a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  archive: 'M3 4h18v4H3zM5 8v12h14V8m-9 4h4',
};

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'glyph');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}

export function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

export function button(label, cls, action, glyph) {
  const b = el('button', cls);
  b.type = 'button';
  b.onclick = action;
  if (glyph) {
    b.append(icon(glyph));
    b.title = label;
    b.setAttribute('aria-label', label);
  } else b.textContent = label;
  return b;
}

export function format(day, options = { weekday: 'long', day: 'numeric', month: 'long' }) {
  const date = new Date(day + 'T12:00:00Z');
  const value = date.toLocaleDateString('es-MX', { ...options, timeZone: 'UTC' });
  return value[0].toUpperCase() + value.slice(1);
}

export const duration = (minutes) =>
  [minutes >= 60 && Math.floor(minutes / 60) + ' h', minutes % 60 && (minutes % 60) + ' min']
    .filter(Boolean)
    .join(' ') || '0 min';
const statuses = {
  completed: 'Completada',
  pending: 'Pendiente',
  missed: 'Sin cumplir',
};
const emptyText = {
  future: 'Aún no hay actividades previstas.',
  missing: 'No hay registros de esta fecha.',
  rest: 'Día libre. Descansar también cuenta.',
};

function task(item, future, change, today) {
  const { title, start_time, end_time, status, pillars } = item;
  const goal = item.goal || item.linked;
  const row = el('article', 'task ' + status);
  const time = el('div', 'time', start_time || '—');
  if (end_time) time.append(el('small', '', end_time));
  const info = el('div', 'taskName');
  info.append(
    el('strong', '', title),
    el(
      'small',
      '',
      [
        item.timer_started ? 'En curso' : future ? 'Programada' : statuses[status],
        ...(goal ? [goal.title] : pillars),
      ].join(' · '),
    ),
  );
  if ((goal || item.canMarkMissed) && !future) {
    const label = item.reason
      ? 'Editar motivo'
      : status === 'missed'
        ? 'Editar resultado o motivo'
        : item.actual_minutes
          ? duration(item.actual_minutes) + ' · Editar'
          : goal
            ? 'Registrar práctica'
            : 'Cambiar resultado';
    info.append(
      button(item.flexible && status === 'pending' ? 'Horario real' : label, 'practiceLink', () =>
        change(item, 'record'),
      ),
    );
  }
  if (item.flexible) {
    if (item.real_start)
      info.append(
        el('small', '', 'Real · ' + item.real_start.slice(0, 5) + ' – ' + item.real_end.slice(0, 5)),
      );
    const tools = el('div', 'taskTools');
    if (item.timer_started) {
      const elapsed = Math.max(0, Math.floor((Date.now() - Date.parse(item.timer_started)) / 60000));
      tools.append(
        button('■ Finalizar · ' + elapsed + ' min', 'practiceLink', () => change(item, 'finish')),
        button('Cancelar reloj', 'practiceLink', () => change(item, 'pending')),
      );
    } else if (status === 'pending') {
      if (today) tools.append(button('▶ Iniciar', 'practiceLink', () => change(item, 'start')));
      if (today || future) tools.append(button('Reprogramar', 'practiceLink', () => change(item, 'hours')));
    }
    if (tools.childElementCount) info.append(tools);
  }
  if (item.reason) info.append(el('small', '', item.reason));
  row.append(time, info);
  if (!future && !item.timer_started) {
    const controls = el('div', 'results');
    function choice(value, label, cls) {
      const selected = status === value;
      const b = button(label, cls, () => change(item, selected ? 'pending' : value));
      b.setAttribute('aria-pressed', selected);
      b.setAttribute('aria-label', (selected ? 'Desmarcar ' : '') + label + ' · ' + title);
      controls.append(b);
    }
    choice('completed', 'La hice', 'check');
    if (goal || item.canMarkMissed) choice('missed', 'No la hice', 'miss');

    row.append(controls);
  }
  return row;
}

function dial({ slots, minute, current }, time) {
  const face = el('div', 'dial');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('aria-hidden', 'true');
  function circle(cls, r, start, length) {
    const arc = document.createElementNS(ns, 'circle');
    for (const [attr, val] of Object.entries({
      class: cls,
      r,
      cx: 60,
      cy: 60,
      pathLength: 1440,
      'stroke-dasharray': length + ' 1440',
      'stroke-dashoffset': -start,
    })) {
      arc.setAttribute(attr, val);
    }
    svg.append(arc);
  }
  circle('track', 48, 0, 1440);
  for (const slot of slots) {
    const { item, start, end } = slot;
    circle(
      slot === current ? 'current' : item.status,
      48,
      start,
      Math.max(4, plannedMinutes(item) ? end - start : 4),
    );
  }
  circle('elapsed', 40, 0, minute);
  circle('hand', 48, minute - 2, 4);
  face.append(svg, el('strong', '', time), el('small', '', 'CDMX'));
  return face;
}

function renderClock(items, now, change) {
  const clock = dayClock(items, now.time);
  const { current, next, minute } = clock;
  const past = clock.past.filter((s) => !s.item.timer_started);
  const slot = current || next || past.at(-1);
  const panel = $('dayClock');
  const info = el('div', 'clockInfo');
  panel.replaceChildren(dial(clock, now.time), info);
  const actions = el('div', 'clockActions');
  for (const running of items.filter((i) => i.timer_started))
    info.append(el('small', 'clockBacklog', 'En curso · ' + running.title));
  const label = current
    ? 'Ahora'
    : next
      ? 'En ' + duration(next.start - minute)
      : slot
        ? 'Por registrar'
        : 'Reloj del día';
  info.append(el('div', 'eyebrow', label));
  if (current && next)
    info.append(el('small', '', 'Después · ' + next.item.start_time + ' · ' + next.item.title));
  if (!slot) {
    const pending = items.some((i) => i.status === 'pending');
    info.append(
      el(
        'h2',
        '',
        pending ? 'Quedan actividades sin horario' : items.length ? 'Día registrado' : 'Sin actividades hoy',
      ),
    );
  } else {
    const { item, start, end } = slot;
    const goal = item.goal || item.linked;
    const period = plannedMinutes(item)
      ? item.start_time +
        ' – ' +
        String(Math.floor(end / 60)).padStart(2, '0') +
        ':' +
        String(end % 60).padStart(2, '0')
      : item.start_time;
    info.append(el('h2', '', item.title), el('small', '', [period, goal?.title].filter(Boolean).join(' · ')));
    if (current && plannedMinutes(item)) {
      const bar = el('div', 'hourBar');
      const fill = el('div');
      fill.style.width = (100 * (minute - start)) / (end - start) + '%';
      bar.append(fill);
      info.append(bar, el('small', '', 'Quedan ' + duration(end - minute)));
    }
    if (item.timer_started) actions.append(button('Finalizar', 'primary', () => change(item, 'finish')));
    else if (current || !next) {
      const minutes = goal && plannedMinutes(item);
      actions.append(
        button(minutes ? 'La hice · ' + duration(minutes) : 'La hice', 'primary', () =>
          change(item, 'completed'),
        ),
      );
      if (item.goal || item.canMarkMissed)
        actions.append(button('No la hice', 'secondary', () => change(item, 'missed')));

      if (goal) actions.append(button('Ajustar tiempo', 'practiceLink', () => change(item, 'record')));
    }
    if (past.length)
      info.append(el('small', 'clockBacklog', 'Atrasadas · ' + past.map((s) => s.item.title).join(' · ')));
  }
  if (actions.childElementCount) panel.append(actions);
}

export function renderToday(data, now, name, change, openRoutine, note) {
  const { day, items, kind, percent, done, pending, minutes } = data;
  const today = day === now.day;
  $('dayClock').hidden = !today;
  if (today) renderClock(items, now, change);
  const future = day > now.day;
  const greeting =
    now.time < '12:00' ? 'Buenos días' : now.time < '19:00' ? 'Buenas tardes' : 'Buenas noches';
  $('greeting').textContent = today ? greeting + (name ? ', ' + name : '') : format(day);
  $('summaryLabel').textContent = today ? 'Avance provisional' : future ? 'Plan del día' : 'Historial';
  const missed = items.filter((i) => i.status === 'missed').length;
  $('summary').replaceChildren(
    ...[
      [done, 'Completadas'],
      [pending, future ? 'Previstas' : 'Pendientes'],
      [missed, 'Sin cumplir'],
    ].map(([n, text]) => {
      const div = el('div');
      div.append(el('strong', '', n), el('span', '', text));
      return div;
    }),
  );
  $('percent').textContent = percent == null ? '—' : percent + '%';
  $('arc').style.strokeDasharray = (percent || 0) + ' 100';
  $('planned').replaceChildren();
  if (minutes) $('planned').append(icon('clock'), duration(minutes) + ' en agenda');
  $('tasks').replaceChildren(...items.map((item) => task(item, future, change, today)));
  if (!items.length) {
    const empty = el('div', 'empty');
    empty.append(icon('calendar'), el('p', '', emptyText[kind]));
    if (today || future) empty.append(button('Ir a Rutina', 'secondary', openRoutine));
    $('tasks').append(empty);
  }
  $('criteria').textContent = !items.length
    ? ''
    : future
      ? 'Vista previa de tu rutina. Puedes marcar las actividades cuando llegue el día.'
      : today
        ? 'Los días sin programar son descansos. Las actividades pendientes al terminar el día cuentan como faltas.'
        : 'Puedes corregir los resultados de este día.';
  const next = items.find(
    (i) => i.status === 'pending' && i.start_time && (!today || i.start_time > now.time),
  );
  $('upcoming').replaceChildren(el('div', 'eyebrow', today ? 'A continuación' : 'Resumen'));
  if (next && today) {
    $('upcoming').append(
      el('strong', '', next.title),
      el('span', 'when', [next.start_time, next.end_time].filter(Boolean).join(' – ')),
    );
  } else {
    const text = future
      ? 'Agenda prevista'
      : day < now.day
        ? 'Día registrado'
        : pending
          ? 'Sin próximas actividades'
          : missed
            ? 'Día registrado'
            : done
              ? 'Todo listo por hoy'
              : 'Tiempo para ti';
    $('upcoming').append(
      el('strong', '', kind === 'missing' ? 'Sin registros' : text),
      el(
        'small',
        '',
        future
          ? 'Las actividades futuras no afectan tu avance.'
          : data.total
            ? done + ' de ' + data.total + ' actividades evaluables completadas'
            : 'Sin actividades evaluables',
      ),
    );
  }
  $('previewNote').textContent = note || 'Escribe una reflexión…';
}

export function renderWeek(day, at, onDay) {
  const monday = weekStart(day);
  const days = Array.from({ length: 7 }, (_, n) => at(shift(monday, n)));
  const { total, done, percent } = summarize(days);
  $('weekSummary').replaceChildren(
    el('h2', '', total ? percent + '% de avance semanal' : 'Semana sin resultados'),
    el(
      'small',
      '',
      total
        ? done + ' de ' + total + ' actividades evaluables completadas'
        : 'Las fechas futuras no afectan tu avance.',
    ),
  );
  $('week').replaceChildren(
    ...days.map((d) => {
      const card = button('', 'panel weekDay', () => onDay(d.day));
      const heading = el('div', 'panelHead');
      heading.append(
        el('strong', '', format(d.day, { weekday: 'long', day: 'numeric', month: 'short' })),
        el('span', 'when', d.percent == null ? '—' : d.percent + '%'),
      );
      card.append(heading);
      for (const item of d.items) {
        const row = el('div', 'weekItem ' + item.status);
        row.append(el('small', '', item.start_time || '—'), el('span', '', item.title));
        if (item.status !== 'pending') row.append(el('small', '', statuses[item.status]));
        card.append(row);
      }
      if (!d.items.length) card.append(el('small', '', emptyText[d.kind]));
      return card;
    }),
  );
}

export function renderRoutine(activities, archived, edit, archive) {
  $('archived').textContent = archived ? 'Ver activas' : 'Ver archivadas';
  const list = activities
    .filter((a) => a.active !== archived)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  $('routine').replaceChildren(
    ...list.map((a) => {
      const row = el('article', 'task');
      const info = el('div', 'taskName');
      const days =
        a.weekdays.length === 7
          ? 'Todos los días'
          : weekLabels.filter((_, i) => a.weekdays.includes(i + 1)).join(' ');
      const dates = [a.start_date, a.end_date].filter(Boolean).join(' – ');
      info.append(
        el('strong', '', a.title),
        el('small', '', [days, dates, ...(a.pillars || [])].filter(Boolean).join(' · ')),
      );
      if (a.goalName) info.append(el('small', 'when', 'Meta · ' + a.goalName));
      const time = el('div', 'time', a.start_time.slice(0, 5));
      if (a.end_time) time.append(el('small', '', a.end_time.slice(0, 5)));
      if (a.legacy) time.append(el('small', '', duration(a.legacy.minutes)));
      row.append(time, info);
      if (a.closed) {
        row.append(button(a.legacy ? 'Reutilizar' : 'Reasignar', 'practiceLink', () => edit(a)));
        return row;
      }
      if (!archived) row.append(button('Editar ' + a.title, 'icon edit', () => edit(a), 'edit'));
      row.append(
        button(
          (archived ? 'Reactivar ' : 'Archivar ') + a.title,
          'icon archive',
          () => archive(a),
          archived ? 'refresh' : 'archive',
        ),
      );
      return row;
    }),
  );
  if (!list.length) {
    const div = el('div', 'empty');
    div.append(
      el(
        'p',
        '',
        archived ? 'Sin actividades archivadas.' : 'Elige una actividad y los días en que se repite.',
      ),
    );
    $('routine').append(div);
  }
}
