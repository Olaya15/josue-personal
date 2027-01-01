import { db } from './client.js';
import { setupRecovery } from './recovery.js';
import { createStore } from './data.js';
import {
  realMinutes,
  historyFor,
  snapshotRows,
  dailyPurpose,
  buildDay,
  plannedMinutes,
  mexicoNow,
  shift,
  weekStart,
} from './domain.js';
import {
  $,
  icon,
  el,
  button,
  format,
  duration,
  renderToday,
  renderWeek,
  renderRoutine,
  pillars,
  weekLabels,
} from './ui.js';
import { renderMini, renderStats } from './stats.js';
import { renderGoals, renderYear } from './goal-ui.js';
import { areas, indexGoals, practicesFor, stage } from './goals.js';

const titles = {
  goals: 'Mis metas',
  year: 'Panorama anual',
  today: 'Hoy',
  week: 'Semana',
  routine: 'Mi rutina',
  stats: 'Evolución',
  journal: 'Diario',
};
let user, store, data, editing, toastTimer;
let page = 'today',
  range = '7',
  archived = false,
  loading = false;
let day = mexicoNow().day,
  now = mexicoNow(),
  requestNumber = 0;
const drafts = new Map();
const writing = new Set();

for (const node of document.querySelectorAll('[data-icon]')) node.append(icon(node.dataset.icon));

function feedback(text) {
  clearTimeout(toastTimer);
  $('message').textContent = text;
  $('message').hidden = !text;
  if (text) toastTimer = setTimeout(() => feedback(''), 2500);
}

function error(text) {
  $('error').hidden = !text;
  $('error').textContent = text;
  if (text) {
    $('error').append(button('Actualizar', 'secondary', () => load()));
    $('error').scrollIntoView({ block: 'nearest' });
  }
}

function userName() {
  const meta = user?.user_metadata;
  return String(meta?.display_name || meta?.full_name || meta?.name || '')
    .trim()
    .split(/\s/)[0]
    .slice(0, 32);
}

function header() {
  $('avatar').textContent = userName().slice(0, 1).toUpperCase() || '•';
  $('name').textContent = userName() || 'Mi perfil';
  $('heading').textContent =
    page === 'today' && day !== now.day ? (day < now.day ? 'Historial' : 'Agenda') : titles[page];
  $('day').value = day;
  $('today').disabled = day === now.day;
  const short = { day: 'numeric', month: 'short', year: 'numeric' };
  $('dateLabel').textContent =
    page === 'week'
      ? format(weekStart(day), { day: 'numeric', month: 'short' }) +
        ' – ' +
        format(shift(weekStart(day), 6), short)
      : format(day, { weekday: 'short', ...short });
  $('dateControls').hidden = ['routine', 'goals', 'year'].includes(page);
  $('addActivity').hidden = page !== 'routine';
  $('addGoal').hidden = page !== 'goals' || !data?.goals;
  $('addGoal').disabled = loading || !!writing.size;
  $('yearPage').hidden = page !== 'year';
  $('addActivity').disabled = !data || loading || !!writing.size;
  $('refresh').disabled = loading || !!writing.size;
  $('loading').hidden = !loading;
  $('pages').hidden = !data;
  $('pages').inert = loading || writing.has('routine');
  for (const b of document.querySelectorAll('[data-page]')) {
    const active = b.dataset.page === page;
    b.setAttribute('aria-current', active ? 'page' : 'false');
    $(b.dataset.page + 'Page').hidden = !active;
  }
}

function render() {
  header();
  if (!data) return;
  if (data.goalError && !loading && $('error').hidden)
    error('No se pudieron cargar las metas. ' + data.goalError);
  const goalsById = new Map(data.focus.map((g) => [g.id, g]));
  const activities = new Map(data.activities.map((a) => [a.id, a]));
  const available = data.activities.filter((a) => !goalsById.get(a.goal_id)?.finished_on);
  const visibleLog = (r) => {
    const id = r.day === now.day ? activities.get(r.activity_id)?.goal_id : r.goal_id;
    const end = goalsById.get(id)?.finished_on;
    return r.timer_started || !end || r.day < end || r.status !== 'pending' || r.missed;
  };
  const logs = data.logs.filter(visibleLog);
  const at = (d) => {
    const history = d < now.day ? historyFor(data.plans, d) : null;
    const missing = history
      ? snapshotRows(d, [...history.routines.values()], data.logs, user.id).map((row) => ({
          ...row,
          virtual: row,
        }))
      : [];
    const view = buildDay(
      d,
      available,
      [...logs, ...missing],
      now,
      practicesFor(data.focus, d, now.day, history?.practices),
      data.hours,
    );
    for (const item of view.items) {
      if (item.goal) continue;
      item.canMarkMissed = !!data.reviews;
      const live = d >= now.day && item.status === 'pending';
      const goal = goalsById.get(live ? activities.get(item.activity_id)?.goal_id : item.goal_id);
      if (goal && (!live || stage(goal) === 'active') && (!goal.finished_on || d <= goal.finished_on))
        item.linked = goal;
    }
    return view;
  };
  const note = drafts.get(day) ?? data.notes[day] ?? '';
  switch (page) {
    case 'today': {
      const view = at(day);
      renderToday(view, now, userName(), changeStatus, () => navigate('routine'), note);
      if (day === now.day)
        for (const r of [...data.logs, ...data.entries]) {
          if (r.timer_started && r.day < day)
            $('dayClock').append(
              button('Temporizador activo · ' + r.day, 'practiceLink', () => openDay(r.day)),
            );
        }
      const purpose = dailyPurpose(now.day, data.focus);
      $('dailyPurpose').hidden = day !== now.day;
      $('dailyMessage').textContent = purpose.message;
      $('dailyGoal').hidden = !purpose.goal;
      $('dailyGoal').textContent = purpose.goal ? 'Tu meta · ' + purpose.goal : '';
      const reviewsDue = data.focus.filter(
        (g) => stage(g) === 'active' && g.due_date <= now.day && !g.reviews.some((r) => r.day >= g.due_date),
      );
      const reminder = $('dueReminder');
      reminder.hidden = day !== now.day || !reviewsDue.length || !data.reviews;
      if (!reminder.hidden) {
        const goal = reviewsDue[0];
        reminder.replaceChildren(
          icon('goals'),
          el('span', '', 'Revisión pendiente · ' + goal.title),
          button('Revisar avance', 'practiceLink', () => reviewGoal(goal)),
        );
      }
      renderMini(day, at, openDay);
      view.items.forEach((item, i) => {
        if (writing.has(item.day + '/' + item.activity_id)) {
          for (const b of $('tasks').children[i].querySelectorAll('button')) b.disabled = true;
        }
      });
      break;
    }
    case 'goals':
      renderGoals(data, now.day, goalFilter, {
        year: () => openYear(),
        filter: filterGoals,
        log: recordPractice,
        review: reviewGoal,
        routine: () => navigate('routine'),
        edit: editGoal,
        transition: transitionGoal,
      });
      break;
    case 'year':
      renderYear(data, now.day, year, data.yearLogs?.filter(visibleLog), {
        year: openYear,
        selected: yearSelection,
        day: openDay,
        log: recordPractice,
      });
      break;
    case 'week':
      renderWeek(day, at, openDay);
      break;
    case 'routine': {
      const rows = data.activities.map((a) => {
        const goal = goalsById.get(a.goal_id);
        return {
          ...a,
          closed: a.active && !!goal?.finished_on,
          active: a.active && !goal?.finished_on,
          goalName: goal && (goal.finished_on ? 'Lograda · ' + goal.title : goal.title),
        };
      });
      for (const g of data.focus) {
        if (!g.activity || stage(g) === 'queued') continue;
        rows.push({
          legacy: g,
          active: !g.finished_on && g.practice_enabled !== false,
          closed: !!g.finished_on,
          title: g.activity,
          start_time: g.start_time,
          weekdays: g.weekdays,
          goalName: g.finished_on ? 'Lograda · ' + g.title : g.title,
        });
      }
      renderRoutine(rows, archived, edit, archive);
      break;
    }
    case 'stats':
      renderStats(day, range, at, openDay, now, data.focus, data.notes);
      break;
    case 'journal':
      $('dayReasons').replaceChildren(
        ...at(day)
          .items.filter((i) => i.reason)
          .map((i) => el('p', '', i.title + ' · ' + i.reason)),
      );

      if ($('notes').value !== note) $('notes').value = note;
      noteStatus();
      break;
  }
}

async function load(target = day) {
  if (!store || writing.size) {
    $('day').value = day;
    return feedback('Espera a que se guarden los cambios.');
  }
  if (!target || target < $('day').min || target > $('day').max) return header();
  const request = ++requestNumber;
  loading = true;
  error('');
  now = mexicoNow();
  if (target !== day) data = null;
  day = target;
  render();
  try {
    const result = await store.load(shift(day, -65), shift(day, 35), now.day);
    if (request !== requestNumber) return;
    const yearLogs = page === 'year' ? await store.yearLogs(year, !!result.reviews) : null;
    if (request === requestNumber) {
      data = {
        ...result,
        yearLogs,
        focus: indexGoals(result.goals, result.entries, now.day, result.linkedLogs, result.reviews),
      };
    }
  } catch (e) {
    if (request === requestNumber) error(e.message);
  } finally {
    if (request === requestNumber) {
      loading = false;
      render();
    }
  }
}

function navigate(name) {
  page = name;
  if (name === 'routine') archived = false;
  render();
  window.scrollTo(0, 0);
}

function openDay(date) {
  if (writing.size) return feedback('Guardando cambios…');
  page = 'today';
  load(date);
  window.scrollTo(0, 0);
}

for (const b of document.querySelectorAll('[data-page]')) {
  b.onclick = () =>
    b.dataset.page === 'year'
      ? openYear()
      : b.dataset.page === 'today' && day !== mexicoNow().day
        ? openDay(mexicoNow().day)
        : navigate(b.dataset.page);
}
for (const b of document.querySelectorAll('[data-days]')) {
  b.onclick = () => {
    range = b.dataset.days;
    render();
  };
}
$('day').onchange = () => load($('day').value);
function move(direction) {
  if (page === 'stats' && range === 'month') {
    const first = day.slice(0, 8) + '01';
    return load(shift(first, direction < 0 ? -1 : 31).slice(0, 8) + '01');
  }
  const step = page === 'week' ? 7 : page === 'stats' ? Number(range) : 1;
  return load(shift(day, direction * step));
}
$('prev').onclick = () => move(-1);
$('next').onclick = () => move(1);
$('today').onclick = () => load(mexicoNow().day);
$('refresh').onclick = () => load();
$('openNotes').onclick = $('previewNote').onclick = () => navigate('journal');
$('openStats').onclick = () => navigate('stats');
$('archived').onclick = () => {
  archived = !archived;
  render();
};

// Guard against late responses after sign-out and repeated taps while saving.
async function write(key, operation, { rollback, alert, reload } = {}) {
  if (loading || writing.has('routine') || (key === 'routine' && writing.size))
    return feedback('Espera a que termine la sincronización.');
  if (writing.has(key) || !store) return;
  const owner = store;
  writing.add(key);
  header();
  error('');
  try {
    const success = await operation(owner);
    if (owner === store) {
      feedback(success);
      if (reload) {
        writing.delete(key);
        await load();
      }
    }
  } catch (e) {
    if (owner !== store) return;
    rollback?.();
    if (alert) $(alert).textContent = e.message;
    else error(e.message);
  } finally {
    if (owner === store) {
      writing.delete(key);
      render();
    }
  }
}

async function saveResult(owner, item, status, minutes, reason = item.reason, session) {
  if (data.hours) session = { real_start: null, real_end: null, timer_started: null, ...session };
  if (!data.plans) reason = undefined;
  else if (status !== 'missed') reason = null;
  const goal = item.goal || item.linked;
  // Update the local view only from the row returned by Supabase. A check
  // needs one write even when the goal already spans several years.
  if (item.goal) {
    const saved = await owner.recordPractice(goal.id, item.day, status, minutes, reason, session);
    if (owner !== store) return;
    data.entries = data.entries.filter((r) => r.day !== item.day || r.goal_id !== goal.id);
    data.entries.push(saved);
  } else {
    const timing = {
      goal_id: goal?.id || null,
      actual_minutes: minutes,
      ...session,
      missed: status === 'missed',
      reason,
    };
    const value = status === 'missed' ? 'pending' : status;
    const saved = item.virtual
      ? await owner.saveMissing(item.virtual, { ...timing, status: value })
      : await owner.setStatus(item.activity_id, item.day, value, { ...timing, session });
    if (owner !== store) return;
    const matches = (r) => r.day === item.day && r.activity_id === item.activity_id;
    data.logs = [...data.logs.filter((r) => !matches(r)), saved];
    data.linkedLogs = data.linkedLogs.filter((r) => !matches(r));
    if (saved.goal_id && saved.status === 'completed') data.linkedLogs.push(saved);
  }
  data.focus = indexGoals(data.goals, data.entries, now.day, data.linkedLogs, data.reviews);
  return session?.timer_started
    ? 'Temporizador iniciado'
    : minutes
      ? duration(minutes) + ' en esta actividad'
      : 'Registro guardado';
}

let scheduling;
$('scope').onchange = () => {
  $('dates').hidden = $('scope').value !== 'range';
};
function reschedule(item) {
  scheduling = item;
  $('hoursName').textContent = item.title + ' · ' + format(item.day);
  $('hoursError').textContent = '';
  $('scope').value = 'day';
  $('scope').querySelector('[value=base]').disabled = item.day !== now.day;
  $('scope').onchange();
  $('fromDay').min = $('untilDay').min = now.day;
  $('fromDay').value = $('untilDay').value = item.day;
  $('newStart').value = item.start_time || '';
  $('newEnd').value = item.end_time || '';
  $('hoursEditor').showModal();
}
$('hoursForm').onsubmit = (e) => {
  e.preventDefault();
  const mode = $('scope').value;
  const start = mode === 'range' ? $('fromDay').value : scheduling.day;
  const end = mode === 'range' ? $('untilDay').value : start;
  const starts = $('newStart').value,
    ends = $('newEnd').value;
  if (start < mexicoNow().day || !end || end < start || ends <= starts)
    return ($('hoursError').textContent = 'Revisa las fechas y elige una hora final posterior al inicio.');
  saveDialog('hours', async (owner) => {
    await owner.reschedule({
      ref: String(scheduling.activity_id),
      day: start,
      until_day: mode === 'base' ? null : end,
      starts,
      ends,
    });
    return 'Horario actualizado';
  });
};

function changeStatus(item, status) {
  if (status === 'hours') return reschedule(item);
  if (status === 'start') {
    if (item.day !== mexicoNow().day) return error('Actualiza el día antes de iniciar.');
    return write('routine', (owner) =>
      saveResult(owner, item, 'pending', 0, null, { timer_started: new Date().toISOString() }),
    );
  }
  if (status === 'finish') {
    const start = new Date(item.timer_started),
      end = new Date();
    const minutes = Math.max(1, Math.round((end - start) / 60000));
    if (end < start || minutes > 1440)
      return recordPractice(item.goal || item.linked, item.day, 'completed', item);
    return write('routine', (owner) =>
      saveResult(owner, item, 'completed', minutes, null, {
        real_start: mexicoNow(start).time,
        real_end: mexicoNow(end).time,
      }),
    );
  }
  const goal = item.goal || item.linked;
  if (goal || data.reviews) {
    const minutes = status === 'completed' && goal ? plannedMinutes(item) : 0;
    if (status === 'record' || (goal && status === 'completed' && !minutes))
      return recordPractice(goal, item.day, status === 'record' ? null : status, item);
    return write('routine', (owner) => saveResult(owner, item, status, minutes));
  }
  if (data.goalError) return error('Actualiza las metas antes de registrar la actividad.');

  const row = data.logs.find((r) => r.activity_id === item.activity_id && r.day === item.day);
  if (!row) return error('Actualiza para recuperar el registro de la actividad.');
  const previous = row.status;
  write(
    item.day + '/' + item.activity_id,
    async (owner) => {
      row.status = status;
      render();
      await owner.setStatus(item.activity_id, item.day, status);
      return 'Cambio guardado';
    },
    {
      rollback: () => {
        row.status = previous;
      },
    },
  );
}

function noteStatus() {
  const saving = writing.has('note');
  $('noteStatus').textContent = saving
    ? 'Guardando…'
    : drafts.has(day)
      ? 'Sin guardar'
      : data.notes[day]
        ? 'Guardada'
        : '';
  $('saveNotes').disabled = saving || !drafts.has(day) || loading;
  $('characters').textContent = $('notes').value.length + ' / 20 000';
}

$('notes').oninput = () => {
  const value = $('notes').value;
  if (value === (data.notes[day] || '') && !writing.has('note')) drafts.delete(day);
  else drafts.set(day, value);
  noteStatus();
};
$('saveNotes').onclick = () =>
  write('note', async (owner) => {
    const text = $('notes').value;
    noteStatus();
    await owner.saveNote(day, text);
    if (owner === store) {
      data.notes[day] = text;
      if (drafts.get(day) === text) drafts.delete(day);
    }
    return 'Nota guardada';
  });
window.addEventListener('beforeunload', (e) => {
  if (drafts.size || writing.size) {
    e.preventDefault();
    e.returnValue = true;
  }
});

$('export').onclick = () =>
  write('export', async (owner) => {
    const records = await owner.exportAll();
    if (owner !== store) return;
    const file = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' });
    const link = el('a');
    link.download = 'proyecto-ascenso-' + now.day + '.json';
    link.href = URL.createObjectURL(file);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return 'Respaldo generado';
  });

function options(container, labels, values) {
  $(container).replaceChildren(
    ...labels.map((name, i) => {
      const label = el('label');
      const input = el('input');
      input.type = 'checkbox';
      input.value = values[i];
      label.append(input, el('span', '', name));
      return label;
    }),
  );
}
options('oldDays', weekLabels, [1, 2, 3, 4, 5, 6, 7]);
options('weekdays', weekLabels, [1, 2, 3, 4, 5, 6, 7]);
options('tags', pillars, pillars);
function select(container, values) {
  for (const c of $(container).querySelectorAll('input')) c.checked = values.includes(c.value);
}
const selected = (id) => [...$(id).querySelectorAll('input:checked')].map((c) => c.value);
for (const b of document.querySelectorAll('[data-week]'))
  b.onclick = () => select('weekdays', b.dataset.week);

let goalFilter = { area: null, stage: 'active' };
let selectedGoal = null,
  practice = null;
let year = Number(now.day.slice(0, 4));
let yearSelection = now.day;

function openYear(value = Number(now.day.slice(0, 4))) {
  if (writing.size || loading) return feedback('Espera a que termine la sincronización.');
  year = value;
  yearSelection = String(year) === now.day.slice(0, 4) ? now.day : year + '-12-31';
  page = 'year';
  if (data) data.yearLogs = null;
  load();
  window.scrollTo(0, 0);
}

function filterGoals(area, stage) {
  goalFilter = { area, stage };
  render();
  $('goalsPage').querySelector('.goalTabs')?.scrollIntoView({ block: 'nearest' });
}

function editGoal(goal = null, area = goalFilter.area) {
  if (loading || writing.size || !data?.goals) return;
  $('oldSchedule').hidden = $('oldSchedule').disabled = !!goal || !!data.reviews;
  selectedGoal = goal;
  $('goalForm').reset();
  $('goalError').textContent = '';
  $('goalHeading').textContent = goal ? 'Editar meta' : 'Nueva meta';
  $('goalArea').value = goal?.area || area || '';
  $('goalArea').disabled = !!goal?.started_on;
  $('goalTitle').value = goal?.title || '';
  select('oldDays', ['1', '3', '5']);
  $('pointLabel').hidden = !data.reviews;
  $('startingPoint').value = goal?.starting_point || '';
  $('goalDue').min = goal ? '1901-01-01' : now.day;
  $('goalDue').value = goal?.due_date || '';
  $('goalStageLabel').hidden = !!goal;
  $('goalStage').value = goalFilter.stage === 'queued' ? 'queued' : 'active';
  $('goalHint').textContent =
    'Ese día compararás tu avance. Tú decides cuándo cerrar la meta. El horario se configura en Rutina.';
  $('goalEditor').showModal();
  $('goalEditor').scrollTop = 0;
}

async function saveDialog(prefix, operation) {
  const dialog = $(prefix + 'Editor');
  const submit = dialog.querySelector('.primary');
  submit.disabled = true;
  dialog.querySelector('.icon').disabled = true;
  await write(
    'routine',
    async (owner) => {
      const text = await operation(owner);
      if (owner === store) dialog.close();
      return text;
    },
    { alert: prefix + 'Error', reload: prefix !== 'practice' || !practice.item },
  );
  submit.disabled = false;
  dialog.querySelector('.icon').disabled = false;
}

function transitionGoal(goal) {
  const finishing = stage(goal) === 'active';
  if (
    finishing &&
    !confirm(
      '¿Marcar «' +
        goal.title +
        '» como lograda? Tu historial se conserva. Las actividades vinculadas de la rutina dejarán de sumar tiempo a esta meta.',
    )
  )
    return;
  const changes = finishing
    ? { finished_on: now.day }
    : { started_on: goal.started_on || now.day, finished_on: null };
  write(
    'routine',
    async (owner) => {
      await owner.saveGoal(goal.id, changes);
      if (owner === store) {
        const next = data.focus.some((g) => g.area === goal.area && stage(g) === 'queued');
        goalFilter = { area: goal.area, stage: finishing ? (next ? 'queued' : 'done') : 'active' };
      }
      return finishing ? 'Meta lograda. Tu historial está guardado.' : 'Meta activa';
    },
    { reload: true },
  );
}

function reviewGoal(goal) {
  selectedGoal = goal;
  $('reviewTitle').textContent = goal.title + ' · ' + duration(goal.total) + ' acumulados hasta hoy';
  $('reflection').value = goal.reviews.find((r) => r.day === now.day)?.reflection || '';
  const current = goal.reviews.find((r) => r.day === now.day);
  const previous = goal.reviews.filter((r) => r.indicators?.length).at(-1);
  $('indicators').value = (current?.indicators || []).map((i) => i.name + ' = ' + i.value).join('\n');
  $('indicators').placeholder = previous
    ? previous.indicators.map((i) => i.name + ' = ').join('\n')
    : 'Flexiones = 15\nDistancia (km) = 3.5';
  $('indicators').closest('details').open = !!current?.indicators?.length;
  $('photo').value = '';
  $('nextReview').value = '';
  $('nextReview').min = shift(now.day, 1);
  $('reviewError').textContent = '';
  $('reviewEditor').showModal();
}
async function compressPhoto(file) {
  if (file.size > 12000000) throw new Error('Elige una imagen menor de 12 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    for (const size of [960, 680, 460]) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', 0.75);
      if (photo.length <= 180000) return photo;
    }
    throw new Error('Elige una foto más pequeña.');
  } finally {
    bitmap.close();
  }
}
$('reviewForm').onsubmit = (e) => {
  e.preventDefault();
  const reflection = $('reflection').value.trim();
  if (!reflection) return ($('reviewError').textContent = 'Escribe tu avance.');
  saveDialog('review', async (owner) => {
    const goal = selectedGoal;
    const next = $('nextReview').value;
    const measures = $('indicators')
      .value.split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        const match = line.match(/^([^=]{1,60})=\s*(-?\d+(?:[.,]\d+)?)\s*$/);
        if (!match || !match[1].trim() || !Number.isFinite(Number(match[2].replace(',', '.'))))
          throw new Error('Usa el formato Flexiones = 15 en cada línea.');
        return { name: match[1].trim(), value: Number(match[2].replace(',', '.')) };
      });
    if (measures.length > 8 || new Set(measures.map((m) => m.name)).size !== measures.length)
      throw new Error('Usa hasta ocho indicadores con nombres distintos.');
    const file = $('photo').files[0];
    const photo = file ? await compressPhoto(file) : goal.reviews.find((r) => r.day === now.day)?.photo;
    if (owner !== store) return;
    try {
      await owner.saveReview(
        goal.id,
        now.day,
        reflection,
        photo,
        measures.length || goal.reviews.some((r) => r.day === now.day && r.indicators) ? measures : undefined,
      );
    } catch (e) {
      if (measures.length && e.code === 'PGRST204')
        throw new Error('Activa SQL 005 en Supabase o deja los indicadores vacíos.');
      if (photo && e.code === 'PGRST204')
        throw new Error('Aplica SQL 004 en Supabase para guardar fotos. Puedes guardar sin foto.');
      throw e;
    }
    if (next && owner === store) {
      try {
        await owner.saveGoal(goal.id, { due_date: next });
      } catch {
        throw new Error('Revisión guardada. Vuelve a intentar guardar la próxima fecha.');
      }
    }
    return 'Revisión guardada';
  });
};
function practiceFields() {
  const actual = practice.item?.flexible && $('practiceStatus').value === 'completed';
  $('sessionFields').hidden = !actual;
  const timed = actual && !!($('realStart').value || $('realEnd').value);
  const show = !timed && !!practice.goal && $('practiceStatus').value === 'completed';
  $('reasonLabel').hidden = !data.plans || $('practiceStatus').value !== 'missed';
  $('actualLabel').hidden = !show;
  $('actualMinutes').disabled = !show;
  $('practiceHint').textContent = actual
    ? timed
      ? 'Si el fin es anterior al inicio, se contará hasta el día siguiente.'
      : 'Deja ambos horarios vacíos si solo conoces la duración.'
    : !practice.goal
      ? 'Se guardará el resultado en tu agenda.'
      : show
        ? 'Escribe los minutos de esta actividad. Al editarlo se reemplaza el valor anterior.'
        : 'Esta actividad no sumará tiempo.';
}

function recordPractice(goal, date, status, item = null) {
  if (loading || writing.size) return feedback('Espera a que termine la sincronización.');
  const record = item || goal.records.get(date);
  practice = { goal, date, item };
  if (page === 'year') yearSelection = date;
  $('practiceTitle').textContent =
    (item?.title || goal.activity) + ' · ' + format(date, { dateStyle: 'medium' });
  $('reason').value = item?.reason || '';
  $('practiceError').textContent = '';
  $('practiceStatus').value = status || (record?.status === 'pending' ? null : record?.status) || 'completed';
  $('actualMinutes').value = record?.actual_minutes || (item ? plannedMinutes(item) : goal?.minutes) || '';
  $('realStart').value = record?.real_start?.slice(0, 5) || '';
  $('realEnd').value = record?.real_end?.slice(0, 5) || '';
  practiceFields();
  $('practiceEditor').showModal();
}

$('realStart').oninput = $('realEnd').oninput = practiceFields;
$('practiceStatus').onchange = practiceFields;
$('practiceForm').onsubmit = (event) => {
  event.preventDefault();
  const { goal, date, item } = practice;
  const status = $('practiceStatus').value;
  let minutes = goal && status === 'completed' ? Number($('actualMinutes').value) : 0;
  let session;
  const real_start = $('realStart').value,
    real_end = $('realEnd').value;
  if (item?.flexible && status === 'completed' && (real_start || real_end)) {
    const same = real_start === item.real_start?.slice(0, 5) && real_end === item.real_end?.slice(0, 5);
    if (!real_start || !real_end || (!same && real_start === real_end))
      return ($('practiceError').textContent = 'Indica un inicio y un fin distintos.');
    minutes = same ? item.actual_minutes : realMinutes(real_start, real_end);
    session = { real_start, real_end };
  }
  saveDialog('practice', async (owner) => {
    if (item) return saveResult(owner, item, status, minutes, $('reason').value.trim() || null, session);
    await owner.recordPractice(goal.id, date, status, minutes);
    return 'Práctica actualizada';
  });
};

$('goalForm').onsubmit = (event) => {
  event.preventDefault();
  const fields = {
    area: $('goalArea').value,
    title: $('goalTitle').value.trim(),
    due_date: $('goalDue').value,
  };
  if (data.reviews) fields.starting_point = $('startingPoint').value.trim() || null;
  if (!selectedGoal && data.reviews) fields.practice_enabled = false;
  if (!selectedGoal && !data.reviews) {
    Object.assign(fields, {
      target_minutes: Math.round(Number($('oldHours').value) * 60),
      activity: $('oldActivity').value.trim(),
      start_time: $('oldTime').value,
      minutes: Number($('oldMinutes').value),
      weekdays: selected('oldDays').map(Number),
    });
    if (!fields.activity || !fields.weekdays.length)
      return ($('goalError').textContent = 'Escribe una actividad y elige al menos un día.');
  }
  if (!fields.title) return ($('goalError').textContent = 'Escribe qué quieres lograr.');
  const id = selectedGoal?.id;
  if (!id) fields.started_on = $('goalStage').value === 'active' ? now.day : null;
  saveDialog('goal', async (owner) => {
    const saved = await owner.saveGoal(id, fields);
    if (owner === store) {
      goalFilter = { area: goalFilter.area ? saved.area : null, stage: stage(saved) };
    }
    return 'Meta guardada';
  });
};

for (const id of ['goalEditor', 'practiceEditor', 'reviewEditor', 'hoursEditor']) {
  const dialog = $(id);
  dialog.querySelector('.icon').onclick = () => dialog.close();
  dialog.oncancel = (event) => {
    if (writing.has('routine')) event.preventDefault();
  };
}
$('goalArea').append(new Option('Elige un área', ''));
for (const [key, [name]] of Object.entries(areas)) $('goalArea').append(new Option(name, key));

$('openYear').onclick = () => openYear(Math.min(Number(day.slice(0, 4)), Number(now.day.slice(0, 4))));
$('addGoal').onclick = () => editGoal();

let legacy;
function edit(a) {
  if (page !== 'routine') return;
  if (loading || writing.size) return feedback('Espera a que termine la sincronización.');
  const copying = a?.closed && a.legacy;
  if (copying) {
    const [h, m] = a.start_time.split(':').map(Number);
    const end = h * 60 + m + a.legacy.minutes;
    a = {
      ...a,
      legacy: null,
      end_time:
        end < 1440 ? [Math.floor(end / 60), end % 60].map((x) => String(x).padStart(2, '0')).join(':') : null,
    };
  }
  editing = a?.id ?? null;
  legacy = a?.legacy;
  $('linkLabel').hidden = !data.reviews || !!legacy;
  const options = data.focus
    .filter((g) => stage(g) === 'active')
    .map((g) => new Option(areas[g.area][0] + ' · ' + g.title, g.id));
  $('activityGoal').replaceChildren(new Option('Sin meta', ''), ...options);
  $('activityGoal').value = a?.goal_id || '';
  if (!$('activityGoal').value) $('activityGoal').value = '';
  $('activityGoal').onchange = () => {
    $('linkHint').hidden = !$('activityGoal').value;
  };
  $('activityGoal').onchange();
  $('title').maxLength = legacy ? 100 : 150;
  $('end').required = !!legacy;
  $('endText').textContent = legacy ? 'Fin' : 'Fin (opcional)';
  $('dialogTitle').textContent = a ? 'Editar actividad' : 'Nueva actividad';
  $('editHint').textContent = a
    ? 'Los cambios se aplican a las próximas fechas. Se conserva el registro de hoy.'
    : 'Se repetirá en los días elegidos. Las fechas pasadas se mantienen intactas.';
  if (a?.closed)
    $('editHint').textContent = copying
      ? 'Se creará una copia para otra meta. El original y su historial se conservan.'
      : 'Elige otra meta activa o deja la actividad sin meta para reactivarla.';
  $('editError').textContent = '';
  $('title').value = a?.title || '';
  $('start').value = a?.start_time?.slice(0, 5) || '';
  $('end').value = a?.end_time?.slice(0, 5) || '';
  if (legacy) {
    const [hour, minute] = $('start').value.split(':').map(Number);
    const end = hour * 60 + minute + legacy.minutes;
    $('end').value = [Math.floor(end / 60) % 24, end % 60].map((n) => String(n).padStart(2, '0')).join(':');
    $('editHint').textContent =
      'Actividad de ' +
      legacy.title +
      '. El horario se actualiza en tu agenda. Se conservan los minutos registrados.';
  }
  select('weekdays', a?.weekdays.map(String) || '1234567');
  $('extra').hidden = !data.extended || !!legacy;
  $('startDate').value = a ? a.start_date || '' : day > now.day && page !== 'routine' ? day : now.day;
  $('endDate').value = a?.end_date || '';
  select('tags', a?.pillars || []);
  $('editor').showModal();
  $('editor').scrollTop = 0;
  $('title').focus();
}
$('addActivity').onclick = () => edit();
$('close').onclick = () => $('editor').close();
$('activityForm').onsubmit = async (e) => {
  e.preventDefault();
  const fields = {
    title: $('title').value.trim(),
    start_time: $('start').value,
    end_time: $('end').value || null,
    weekdays: selected('weekdays').map(Number),
  };
  if (data.reviews && !legacy) fields.goal_id = $('activityGoal').value || null;
  if (data.extended && !legacy)
    Object.assign(fields, {
      start_date: $('startDate').value || null,
      end_date: $('endDate').value || null,
      pillars: selected('tags'),
    });
  const warning = $('editError');
  if (!fields.title) return (warning.textContent = 'Escribe un nombre para tu actividad.');
  if (!fields.weekdays.length) return (warning.textContent = 'Selecciona al menos un día.');
  if (!legacy && fields.end_time && fields.end_time <= fields.start_time)
    return (warning.textContent = 'El fin debe ser posterior al inicio.');
  if (fields.end_date && fields.start_date && fields.end_date < fields.start_date)
    return (warning.textContent = 'Revisa el intervalo de fechas.');
  $('saveActivity').disabled = true;
  await write(
    'routine',
    async (owner) => {
      if (legacy) {
        const minutes = plannedMinutes(fields);
        if (!minutes) throw new Error('El fin debe ser posterior al inicio dentro del mismo día.');
        await owner.saveGoal(legacy.id, {
          activity: fields.title,
          weekdays: fields.weekdays,
          start_time: fields.start_time,
          minutes,
        });
      } else await owner.saveActivity(editing, fields);
      if (owner === store) {
        $('editor').close();
        archived = false;
      }
      return 'Rutina guardada';
    },
    { alert: 'editError', reload: true },
  );
  $('saveActivity').disabled = false;
};

function archive(a) {
  if (a.legacy && !data.reviews) return feedback('Falta aplicar la actualización 003 en Supabase.');
  if (a.active && !confirm('¿Archivar esta actividad? Se conservan las fechas registradas, incluido hoy.'))
    return;
  write(
    'routine',
    async (owner) => {
      if (a.legacy) await owner.saveGoal(a.legacy.id, { practice_enabled: !a.active });
      else await owner.setActive(a.id, !a.active);
      return a.active ? 'Actividad archivada' : 'Actividad reactivada';
    },
    { reload: true },
  );
}

$('profile').onclick = () => {
  $('profileError').textContent = '';
  $('displayName').value = userName();
  $('personal').showModal();
};
$('cancelName').onclick = () => $('personal').close();
$('nameForm').onsubmit = (e) => {
  e.preventDefault();
  write(
    'profile',
    async (owner) => {
      const name = $('displayName').value.trim();
      if (!name) throw new Error('Escribe un nombre.');
      const result = await db.auth.updateUser({ data: { display_name: name } });
      if (result.error) throw new Error('No se pudo guardar el nombre. Revisa tu sesión.');
      if (owner === store) {
        user = result.data.user;
        $('personal').close();
      }
      return 'Nombre guardado';
    },
    { alert: 'profileError' },
  );
};

function session(next) {
  if (user?.id && user.id === next?.id) {
    user = next;
    header();
    return;
  }
  ++requestNumber;
  store = null;
  data = null;
  user = next;
  writing.clear();
  drafts.clear();
  scheduling = practice = selectedGoal = legacy = null;
  $('activityGoal').replaceChildren();
  goalFilter = { area: null, stage: 'active' };
  for (const id of ['goalEditor', 'practiceEditor', 'reviewEditor', 'hoursEditor']) {
    $(id).close();
    $(id).querySelector('form').reset();
  }
  for (const id of ['goalsPage', 'yearPage', 'practiceTitle', 'goalError', 'practiceError'])
    $(id).replaceChildren();
  feedback('');
  error('');
  $('editor').close();
  $('personal').close();
  $('app').hidden = !user;
  $('login').hidden = !!user;
  $('activityForm').reset();
  $('nameForm').reset();
  $('loginForm').reset();
  editing = null;
  $('password').type = 'password';
  $('reveal').setAttribute('aria-label', 'Mostrar contraseña');
  $('loginError').textContent = '';
  $('enter').disabled = false;
  $('createAccount').disabled = $('forgotPassword').disabled = false;
  if (user) {
    $('loginStatus').textContent = '';
    $('signupForm').reset();
    $('signupForm').hidden = true;
    $('recoveryForm').reset();
    $('recoveryForm').hidden = true;
    $('loginForm').hidden = false;
  }
  for (const id of ['notes', 'displayName', 'title']) $(id).value = '';
  for (const id of [
    'name',
    'avatar',
    'dueReminder',
    'reviewTitle',
    'reviewError',
    'dayClock',
    'editHint',
    'dayReasons',
    'dailyMessage',
    'dailyGoal',
    'greeting',
    'previewNote',
    'tasks',
    'week',
    'routine',
    'details',
    'upcoming',
    'chart',
    'miniChart',
    'pillars',
    'metrics',
    'insights',
    'evolution',
    'weekSummary',
    'comparison',
    'summary',
    'percent',
  ])
    $(id).replaceChildren();
  if (user) {
    page = 'today';
    range = '7';
    archived = false;
    store = createStore(db, user.id);
    load(mexicoNow().day);
  }
}

$('reveal').onclick = () => {
  const show = $('password').type === 'password';
  $('password').type = show ? 'text' : 'password';
  $('reveal').setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
};
$('loginForm').onsubmit = async (e) => {
  e.preventDefault();
  $('enter').disabled = true;
  $('createAccount').disabled = $('forgotPassword').disabled = true;
  $('loginStatus').textContent = '';
  $('loginError').textContent = '';
  try {
    const { error } = await db.auth.signInWithPassword({
      email: $('email').value.trim(),
      password: $('password').value,
    });
    if (error) throw error;
  } catch (err) {
    $('loginError').textContent =
      err.code === 'email_not_confirmed'
        ? 'Confirma tu correo antes de iniciar sesión. Revisa también la carpeta de spam.'
        : err.code === 'invalid_credentials'
          ? 'Revisa tu correo y contraseña.'
          : 'No se pudo iniciar sesión. Comprueba tu conexión y vuelve a intentarlo.';
  } finally {
    $('password').value = '';
    $('enter').disabled = false;
    $('createAccount').disabled = $('forgotPassword').disabled = false;
  }
};
$('logout').onclick = async () => {
  if (writing.size) return feedback('Espera a que se guarden los cambios.');
  if (drafts.size && !confirm('Hay notas sin guardar. ¿Salir y descartar los borradores?')) return;
  const result = await db.auth.signOut({ scope: 'local' });
  if (result.error) error('No se pudo cerrar la sesión. Vuelve a intentarlo.');
};
setupRecovery(() => {
  db.auth.onAuthStateChange((event, current) => {
    if (['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) {
      session(current?.user);
    }
  });
});

function tick() {
  if (!store || loading || writing.size || document.querySelector('dialog[open]')) return;
  const clock = mexicoNow();
  if (clock.day !== now.day) load(day === now.day ? clock.day : day);
  else if (clock.time !== now.time && page !== 'year' && page !== 'goals') {
    now = clock;
    render();
  }
}
setInterval(tick, 15000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !store || loading || writing.size || document.querySelector('dialog[open]')) return;
  tick();
  if (!loading && !drafts.has(day)) load();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    console.warn('Caché de recursos no disponible. La aplicación requiere conexión.');
  });
}
