import { db } from './client.js';
import { setupRecovery } from './recovery.js';
import { createStore } from './data.js';
import { buildDay, mexicoNow, shift, weekStart } from './domain.js';
import {
  $,
  icon,
  el,
  button,
  format,
  renderToday,
  renderWeek,
  renderRoutine,
  pillars,
  weekLabels,
} from './ui.js';
import { renderMini, renderStats } from './stats.js';

const titles = { today: 'Hoy', week: 'Semana', routine: 'Mi rutina', stats: 'Progreso', journal: 'Diario' };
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
  $('dateControls').hidden = page === 'routine';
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
  const at = (d) => buildDay(d, data.activities, data.logs, now);
  const note = drafts.get(day) ?? data.notes[day] ?? '';
  switch (page) {
    case 'today': {
      const view = at(day);
      renderToday(view, now, userName(), changeStatus, () => edit(), note);
      renderMini(day, at, openDay);
      view.items.forEach((item, i) => {
        if (writing.has(item.day + '/' + item.activity_id)) {
          for (const b of $('tasks').children[i].querySelectorAll('button')) b.disabled = true;
        }
      });
      break;
    }
    case 'week':
      renderWeek(day, at, openDay);
      break;
    case 'routine':
      renderRoutine(data.activities, archived, edit, archive, () => edit());
      break;
    case 'stats':
      renderStats(day, range, at, openDay);
      break;
    case 'journal':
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
    if (request === requestNumber) data = result;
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
    b.dataset.page === 'today' && day !== mexicoNow().day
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

function changeStatus(item, status) {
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
options('weekdays', weekLabels, [1, 2, 3, 4, 5, 6, 7]);
options('tags', pillars, pillars);
function select(container, values) {
  for (const c of $(container).querySelectorAll('input')) c.checked = values.includes(c.value);
}
const selected = (id) => [...$(id).querySelectorAll('input:checked')].map((c) => c.value);
for (const b of document.querySelectorAll('[data-week]'))
  b.onclick = () => select('weekdays', b.dataset.week);

function edit(a) {
  if (loading || writing.size) return feedback('Espera a que termine la sincronización.');
  editing = a?.id ?? null;
  $('dialogTitle').textContent = a ? 'Editar actividad' : 'Nueva actividad';
  $('editHint').textContent = a
    ? 'Los cambios se aplican a las próximas fechas. Se conserva el registro de hoy.'
    : 'Se repetirá en los días elegidos. Las fechas pasadas se mantienen intactas.';
  $('editError').textContent = '';
  $('title').value = a?.title || '';
  $('start').value = a?.start_time?.slice(0, 5) || '';
  $('end').value = a?.end_time?.slice(0, 5) || '';
  select('weekdays', a?.weekdays.map(String) || '1234567');
  $('extra').hidden = !data.extended;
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
  if (data.extended)
    Object.assign(fields, {
      start_date: $('startDate').value || null,
      end_date: $('endDate').value || null,
      pillars: selected('tags'),
    });
  const warning = $('editError');
  if (!fields.title) return (warning.textContent = 'Escribe un nombre para tu actividad.');
  if (!fields.weekdays.length) return (warning.textContent = 'Selecciona al menos un día.');
  if (fields.end_time && fields.end_time <= fields.start_time)
    return (warning.textContent = 'El fin debe ser posterior al inicio.');
  if (fields.end_date && fields.start_date && fields.end_date < fields.start_date)
    return (warning.textContent = 'Revisa el intervalo de fechas.');
  $('saveActivity').disabled = true;
  await write(
    'routine',
    async (owner) => {
      await owner.saveActivity(editing, fields);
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
  if (a.active && !confirm('¿Archivar esta actividad? Se conservan las fechas registradas, incluido hoy.'))
    return;
  write(
    'routine',
    async (owner) => {
      await owner.setActive(a.id, !a.active);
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
  $('forgotPassword').disabled = false;
  if (user) {
    $('loginStatus').textContent = '';
    $('recoveryForm').reset();
    $('recoveryForm').hidden = true;
    $('loginForm').hidden = false;
  }
  for (const id of ['notes', 'displayName', 'title']) $(id).value = '';
  for (const id of [
    'name',
    'avatar',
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
  $('forgotPassword').disabled = true;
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
      err.code === 'invalid_credentials'
        ? 'Revisa tu correo y contraseña.'
        : 'No se pudo iniciar sesión. Comprueba tu conexión y vuelve a intentarlo.';
  } finally {
    $('password').value = '';
    $('enter').disabled = false;
    $('forgotPassword').disabled = false;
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
  else if (clock.time !== now.time) {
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
