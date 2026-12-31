import { $, el, button, format, icon, duration, weekLabels } from './ui.js';
import { areas, stage, annualSummary, calendarDates } from './goals.js';
import { historyFor, weekday } from './domain.js';

const dateFormatter = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const date = (day) => dateFormatter.format(new Date(day));
const stages = { active: 'Activas', queued: 'Próximas', done: 'Logradas' };

function row(...children) {
  const line = el('div', 'panelHead');
  line.append(...children);
  return line;
}

function badge(area) {
  const node = el('div', 'areaBadge');
  node.append(icon(areas[area][1]));
  return node;
}

function goalCard(g, today, actions, data) {
  const card = el('article', 'panel goalCard');
  card.style.setProperty('--accent', areas[g.area][2]);
  const name = el('div', 'goalName');
  name.append(el('small', '', areas[g.area][0]), el('h3', '', g.title));
  card.append(
    row(
      badge(g.area),
      name,
      button('Editar meta', 'icon', () => actions.edit(g), 'edit'),
    ),
  );
  const controls = el('div', 'goalControls');
  const state = stage(g);
  const reviewed = g.reviews.some((r) => r.day >= g.due_date);
  const due = state === 'active' && g.due_date <= today && !reviewed;
  card.append(
    el(
      'p',
      due ? 'reviewDue' : 'practicePlan',
      g.finished_on
        ? 'Lograda el ' + date(g.finished_on)
        : (due ? 'Revisión pendiente' : reviewed ? 'Fecha revisada' : 'Fecha de revisión') +
            ' · ' +
            date(g.due_date),
    ),
  );
  if (g.starting_point) card.append(el('p', 'startingPoint', 'Punto de partida · ' + g.starting_point));
  if (state !== 'queued') {
    const metrics = el('div', 'invested');
    for (const [value, label] of [
      [duration(g.total), 'Acumulado'],
      [duration(g.week), 'Esta semana'],
      [g.daily.size, 'Días activos'],
    ]) {
      const valueBox = el('div');
      valueBox.append(el('strong', '', value), el('small', '', label));
      metrics.append(valueBox);
    }
    card.append(metrics);
    if (g.reviews.length) {
      const last = g.reviews.at(-1);
      if (last.day < today && state === 'active')
        card.append(
          el(
            'p',
            'practicePlan',
            duration(g.total - last.minutes) + ' desde tu revisión del ' + date(last.day),
          ),
        );
      const history = el('details', 'reviewHistory');
      history.open = due;
      history.append(el('summary', '', 'Mis revisiones · ' + g.reviews.length));
      for (const review of [...g.reviews].reverse()) {
        history.append(
          el('small', '', date(review.day) + ' · ' + duration(review.minutes) + ' acumulados'),
          el('p', '', review.reflection),
        );
        for (const m of review.indicators || [])
          if (m?.name) history.append(el('small', '', m.name + ' · ' + m.value));
        if (review.photo?.startsWith('data:image/jpeg;base64,')) {
          const image = el('img', 'reviewPhoto');
          image.alt = 'Registro del ' + date(review.day);
          image.loading = 'lazy';
          image.src = review.photo;
          history.append(image);
        }
      }
      card.append(history);
    }
  }
  if (state === 'active') {
    const schedules = data.activities.filter((a) => a.active && a.goal_id === g.id);
    if (g.activity && g.practice_enabled !== false) schedules.unshift({ ...g, title: g.activity });
    if (schedules.length) {
      for (const a of schedules) {
        const days = a.weekdays.map((i) => weekLabels[i - 1]).join(' ');
        const hours = [a.start_time, a.end_time]
          .filter(Boolean)
          .map((t) => t.slice(0, 5))
          .join(' – ');
        card.append(
          el(
            'p',
            'practicePlan',
            [a.title, hours, a.minutes && duration(a.minutes), days].filter(Boolean).join(' · '),
          ),
        );
      }
    } else
      card.append(
        el('p', 'practicePlan', 'En Rutina, vincula una actividad a esta meta para empezar a sumar tiempo.'),
      );
    if (data.reviews) {
      controls.append(
        button(
          g.reviews.some((r) => r.day === today) ? 'Editar revisión de hoy' : 'Revisar avance',
          due ? 'primary' : 'secondary',
          () => actions.review(g),
        ),
        button('Ver rutina', 'secondary', actions.routine),
      );
    }
    controls.append(button('Completar meta', 'practiceLink', () => actions.transition(g)));
  } else
    controls.append(
      button(state === 'queued' ? 'Activar meta' : 'Reabrir meta', 'secondary', () => actions.transition(g)),
    );
  card.append(controls);
  return card;
}

function focusPanel(goals, filter, actions) {
  const panel = el('section', 'panel');
  panel.append(
    row(
      el('h2', '', 'Mis áreas'),
      button('Ver todas', 'practiceLink', () => actions.filter(null, 'active')),
    ),
  );
  const grid = el('div', 'areaGrid');
  for (const [key, [name, glyph, color]] of Object.entries(areas)) {
    const list = goals.filter((g) => g.area === key);
    const active = list.filter((g) => stage(g) === 'active');
    const cell = button('', '', () => {
      if (!list.length) return actions.edit(null, key);
      actions.filter(key, active.length ? 'active' : stage(list[0]));
    });
    cell.style.setProperty('--accent', color);
    cell.setAttribute('aria-pressed', filter === key);
    const time = active.reduce((sum, g) => sum + g.total, 0);
    const caption = active.length ? duration(time) : list.length ? 'Ver metas' : '+ Meta';
    cell.append(icon(glyph), el('span', '', name), el('small', '', caption));
    grid.append(cell);
  }
  panel.append(grid, el('small', '', 'Tiempo acumulado en metas activas.'));
  return panel;
}

function distribution(goals) {
  const panel = el('section', 'panel');
  const total = goals.reduce((sum, g) => sum + g.total, 0);
  const track = el('div', 'focusTrack');
  panel.append(
    el('h2', '', '¿A dónde va mi tiempo?'),
    el('small', '', 'Todas las metas · ' + duration(total)),
    track,
  );
  const byArea = new Map();
  for (const g of goals) {
    if (g.total) byArea.set(g.area, (byArea.get(g.area) || 0) + g.total);
  }
  for (const [key, minutes] of [...byArea].sort((a, b) => b[1] - a[1])) {
    const [name, , color] = areas[key];
    const part = el('div');
    part.style.backgroundColor = color;
    part.style.flex = minutes;
    track.append(part);
    const dot = el('i', 'areaDot');
    dot.style.backgroundColor = color;
    panel.append(
      row(
        dot,
        el('span', 'goalName', name + ' · ' + duration(minutes)),
        el('strong', '', Math.round((minutes * 100) / total) + '%'),
      ),
    );
  }
  if (!total) panel.append(el('small', '', 'Registra tus minutos reales para ver la distribución.'));
  return panel;
}

export function renderGoals(data, today, filter, actions) {
  const root = $('goalsPage');
  const goals = data.focus;
  const summary = el('div', 'hero focusHero');
  const intro = el('div');
  intro.append(el('div', 'eyebrow', 'Enfoque actual'), el('h2', '', '¿Qué estás construyendo?'));
  const active = goals.filter((g) => stage(g) === 'active');
  if (data.goals)
    intro.append(
      el(
        'p',
        '',
        active.length +
          (active.length === 1 ? ' activa · ' : ' activas · ') +
          duration(goals.reduce((n, g) => n + g.week, 0)) +
          ' esta semana',
      ),
    );
  intro.append(button('Panorama anual', 'secondary', actions.year));
  summary.append(intro);
  root.replaceChildren(summary);
  if (!data.goals) {
    root.append(
      el(
        'p',
        'panel',
        data.goalError ||
          'El administrador debe habilitar las metas en Supabase. Ya puedes consultar el panorama anual de tu rutina.',
      ),
    );
    return;
  }
  if (!data.reviews)
    root.append(
      el(
        'p',
        'panel',
        'Falta aplicar el SQL 003 en Supabase para crear metas sin horario, vincular actividades y guardar revisiones.',
      ),
    );
  const layout = el('div', 'focusLayout');
  const main = el('div', 'goalStack');
  const side = el('div', 'goalStack');
  const filtered = goals.filter((g) => !filter.area || g.area === filter.area);
  const tabs = el('div', 'switch goalTabs');
  for (const [key, label] of Object.entries(stages)) {
    const count = filtered.filter((g) => stage(g) === key).length;
    const tab = button(label + ' · ' + count, '', () => actions.filter(filter.area, key));
    tab.setAttribute('aria-pressed', key === filter.stage);
    tabs.append(tab);
  }
  if (filter.area)
    main.append(
      row(
        el('h2', '', areas[filter.area][0]),
        button('Ver todas', 'practiceLink', () => actions.filter(null, filter.stage)),
      ),
    );
  main.append(tabs);
  const visible = filtered.filter((g) => stage(g) === filter.stage);
  for (const goal of visible) main.append(goalCard(goal, today, actions, data));
  if (!visible.length) {
    const empty = el('div', 'panel');
    empty.append(
      el('h3', '', goals.length ? 'Sin metas en esta sección' : 'Elige tu primera meta'),
      el(
        'p',
        'caption',
        'Elige tu área, describe qué quieres lograr y fija una fecha para revisar tu avance.',
      ),
      button('Crear meta', 'practiceLink', () => actions.edit(null, filter.area)),
    );
    main.append(empty);
  }
  side.append(focusPanel(goals, filter.area, actions), distribution(goals));
  layout.append(main, side);
  root.append(layout);
}

const states = {
  completed: 'Cumplido',
  missed: 'Sin cumplir',
  skipped: 'Descanso extra',
  rest: 'Descanso programado',
  missing: 'Sin registro',
  pending: 'Pendiente',
  future: 'Futuro',
  outside: 'Fuera del plan',
  unknown: 'Sin registro',
};

function yearCard(days, today, records, goal, title, color, actions) {
  const result = annualSummary(days, today, records, goal);
  const card = el('article', 'panel annualCard');
  card.style.setProperty('--accent', color);
  const heading = el('div', 'goalName');
  heading.append(el('h3', '', title));
  if (!goal && result.minutes) heading.append(el('small', '', duration(result.minutes) + ' invertidos'));
  if (goal) heading.append(el('small', '', goal.title + ' · ' + duration(result.minutes)));
  card.append(row(heading, el('strong', 'areaPercent', result.percent == null ? '—' : result.percent + '%')));
  const grid = el('div', 'heatmap');
  const offset = weekday(days[0]) - 1;
  grid.style.setProperty('--weeks', Math.ceil((days.length + offset) / 7));
  weekLabels.forEach((letter, i) => {
    const label = el('span', '', letter);
    label.style.gridArea = i + 2 + ' / 1';
    grid.append(label);
  });
  const choice = el('div', 'yearChoice');
  const description = el('span');
  const field = el('input');
  field.type = 'date';
  field.min = days[0];
  field.max = days.at(-1);
  field.setAttribute('aria-label', 'Fecha de ' + title);
  const open = button('Ver día', 'practiceLink', () => {
    const d = field.value;
    actions.day(d);
  });
  let selected;
  function choose(index) {
    if (index < 0) return;
    selected?.classList.remove('chosen');
    selected = grid.querySelector('[data-index="' + index + '"]');
    selected.classList.add('chosen');
    field.value = days[index];
    description.textContent = selected.title.split(' · ').slice(1).join(' · ');
  }
  field.onchange = () => {
    if (field.validity.valid && field.value) choose(days.indexOf(field.value));
    else field.value = selected.dataset.date;
  };
  days.forEach((day, i) => {
    const col = 2 + Math.floor((offset + i) / 7);
    if (day.endsWith('-01')) {
      const month = el('span', '', format(day, { month: 'short' }).slice(0, 3));
      month.style.gridArea = '1 / ' + col;
      grid.append(month);
    }
    const cell = el('i', 'heat ' + result.states[i]);
    cell.dataset.index = i;
    cell.dataset.date = day;
    cell.style.gridArea = 2 + ((offset + i) % 7) + ' / ' + col;
    const minutes = records.get(day)?.actual_minutes;
    cell.title = date(day) + ' · ' + states[result.states[i]] + (minutes ? ' · ' + duration(minutes) : '');
    grid.append(cell);
  });
  grid.onclick = (e) => {
    if (e.target.dataset.index) choose(Number(e.target.dataset.index));
  };
  choose(days.includes(actions.selected) ? days.indexOf(actions.selected) : days.length - 1);
  const stats = el('div', 'annualStats');
  for (const label of [
    result.done + ' cumplidos',
    result.missed + ' sin cumplir',
    goal && result.missing + ' sin registro',
    'Racha · ' + result.streak,
    'Mejor · ' + result.best,
  ]) {
    if (label) stats.append(el('small', '', label));
  }
  choice.append(field, description, open);
  stats.append(choice);
  card.append(grid, stats);
  return card;
}

export function renderYear(data, today, year, logs, actions) {
  const root = $('yearPage');
  const controls = row(
    button('Año anterior', 'icon', () => actions.year(year - 1), 'left'),
    el('h2', '', year),
    button('Año siguiente', 'icon', () => actions.year(year + 1), 'right'),
  );
  controls.firstChild.disabled = year <= 1901;
  controls.lastChild.disabled = year >= Number(today.slice(0, 4));
  root.replaceChildren(controls);
  if (!logs) {
    root.append(el('p', '', 'Cargando panorama…'));
    return;
  }
  const legend = el('div', 'annualLegend');
  for (const key of ['completed', 'missed', 'rest', 'skipped', 'missing', 'pending', 'future', 'outside']) {
    const label = el('small');
    label.append(el('i', 'heat ' + key), states[key]);
    legend.append(label);
  }
  root.append(
    legend,
    el(
      'p',
      'caption',
      'Solo cuentan los cumplidos y sin cumplir. Los días libres de tu rutina son automáticos. Usa Descanso extra si decides descansar en un día programado. Los pendientes pasan a sin cumplir al día siguiente.',
    ),
  );
  const days = calendarDates(String(year));
  const cards = [];
  const groups = new Map();
  const practices = new Map(
    data.focus
      .filter(
        (g) =>
          g.activity &&
          g.started_on &&
          g.started_on <= days.at(-1) &&
          (!g.finished_on || g.finished_on >= days[0]),
      )
      .map((g) => [g.id, new Map(g.records)]),
  );
  for (const log of logs) {
    if (!groups.has(log.activity_id)) groups.set(log.activity_id, new Map());
    groups.get(log.activity_id).set(log.day, log);
  }
  const start = data.plans?.[0]?.day;
  const histories = days.filter((d) => d <= today && d >= start).map((d) => [d, historyFor(data.plans, d)]);
  for (const [d, h] of histories) {
    for (const id of h.routines.keys()) if (!groups.has(id)) groups.set(id, new Map());
  }
  function complete(records, id, type) {
    for (const [d, h] of histories) {
      if (records.has(d)) continue;
      const a = h[type].get(id);
      const status = !a
        ? 'outside'
        : !a.weekdays.includes(weekday(d))
          ? 'rest'
          : d === today
            ? 'pending'
            : 'missed';
      records.set(d, { status, day: d, title_snapshot: a?.title, goal_id: a?.goal_id });
    }
  }
  for (const [id, records] of practices) {
    const g = data.focus.find((x) => x.id === id);
    complete(records, id, 'practices');
    cards.push(yearCard(days, today, records, g, g.activity, areas[g.area][2], actions));
  }
  for (const [id, records] of groups) complete(records, id, 'routines');
  for (const records of groups.values()) {
    const latest = [...records.values()]
      .filter((r) => r.title_snapshot)
      .sort((a, b) => a.day.localeCompare(b.day))
      .at(-1);
    const title = latest?.title_snapshot || 'Actividad';
    const goal = data.focus.find((g) => g.id === latest?.goal_id);
    const color = goal ? areas[goal.area][2] : Object.values(areas)[cards.length % 9][2];
    cards.push(yearCard(days, today, records, null, title, color, actions));
  }
  root.append(...cards);
  if (!cards.length) root.append(el('p', 'panel', 'Todavía no hay registros en este año.'));
}
