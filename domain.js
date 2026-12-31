// Civil dates are always YYYY-MM-DD in Mexico City. Only the clock depends on
// a time zone. Calendar arithmetic uses UTC, independent of the device zone.
const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Mexico_City',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function mexicoNow(date = new Date()) {
  const parts = Object.fromEntries(clock.formatToParts(date).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function civilDate(day) {
  if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !day.startsWith('0000')) {
    const date = new Date(day + 'T12:00:00Z');
    if (Number.isFinite(date.valueOf()) && date.toISOString().startsWith(day)) return date;
  }
  throw new RangeError('Fecha inválida. Usa el formato AAAA-MM-DD.');
}

export function shift(day, n) {
  const date = civilDate(day);
  if (!Number.isInteger(n)) throw new RangeError('Se requiere un número entero de días.');
  date.setUTCDate(date.getUTCDate() + n);
  if (!(date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999)) {
    throw new RangeError('Fecha fuera del intervalo 0001–9999.');
  }
  return date.toISOString().slice(0, 10);
}

export function weekday(day) {
  return civilDate(day).getUTCDay() || 7;
}

export function weekStart(day) {
  return shift(day, 1 - weekday(day));
}

function scheduled(day, activities) {
  const dow = weekday(day);
  return activities.filter(
    (activity) =>
      activity.active &&
      activity.weekdays.includes(dow) &&
      (!activity.start_date || day >= activity.start_date) &&
      (!activity.end_date || day <= activity.end_date),
  );
}

function time(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?$/.test(value)
    ? value.slice(0, 5)
    : null;
}

function details(source) {
  const pillars = Array.isArray(source.pillars)
    ? [...new Set(source.pillars.filter((p) => typeof p === 'string' && p.length))]
    : [];
  return { start_time: time(source.start_time), end_time: time(source.end_time), pillars };
}

// Legacy logs can have free text in notes. Never infer their hours from an
// editable routine or rewrite the text to add metadata.
function readSnapshot(notes) {
  if (typeof notes === 'string' && notes.startsWith('{')) {
    try {
      const metadata = JSON.parse(notes);
      if (metadata.josue_snapshot === 1) return details(metadata);
    } catch {
      // Free text is valid here.
    }
  }
  return details({});
}

// Call only for today, after loading this user's rows. The matching database
// insert must also ignore conflicts in case another device got there first.
export function snapshotRows(day, activities, logs, userId) {
  const seen = new Set(logs.filter((log) => log.day === day).map((log) => log.activity_id));
  const rows = [];
  for (const activity of scheduled(day, activities)) {
    if (seen.has(activity.id)) continue;
    seen.add(activity.id);
    rows.push({
      user_id: userId,
      day,
      activity_id: activity.id,
      ...(activity.goal_id !== undefined ? { goal_id: activity.goal_id } : {}),
      status: 'pending',
      title_snapshot: activity.title,
      notes: JSON.stringify({ josue_snapshot: 1, ...details(activity) }),
    });
  }
  return rows;
}

export function minuteOfDay(value) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function percentage(done, total) {
  return total ? Math.round((done * 100) / total) : null;
}

export function buildDay(day, activities, logs, now = mexicoNow(), practices = [], hours) {
  civilDate(day);
  const future = day > now.day;
  const byId = new Map();
  if (!future) {
    for (const log of logs) {
      if (log.day !== day) continue;
      byId.set(log.activity_id, {
        day,
        activity_id: log.activity_id,
        status:
          log.status === 'skipped' || log.missed || (day < now.day && log.status === 'pending')
            ? 'missed'
            : log.status,
        ...(log.goal_id ? { goal_id: log.goal_id, actual_minutes: log.actual_minutes } : {}),
        ...(log.reason ? { reason: log.reason } : {}),
        ...(log.virtual ? { virtual: log.virtual } : {}),
        title: log.title_snapshot || 'Actividad sin título',
        ...readSnapshot(log.notes),
        ...(log.timer_started ? { timer_started: log.timer_started } : {}),
        ...(log.real_start ? { real_start: log.real_start, real_end: log.real_end } : {}),
        ...(log.actual_minutes ? { actual_minutes: log.actual_minutes } : {}),
      });
    }
  }
  // Today's saved instances take precedence over live routine changes.
  // Never project today's routine backwards onto a day with no evidence.
  if (day >= now.day) {
    for (const activity of scheduled(day, activities)) {
      if (byId.has(activity.id)) continue;
      byId.set(activity.id, {
        day,
        activity_id: activity.id,
        status: 'pending',
        title: activity.title,
        ...details(activity),
      });
    }
  }
  const items = [...byId.values(), ...practices];
  for (const item of items) applyHours(item, hours);
  items.sort(
    (a, b) =>
      (a.start_time ?? '99').localeCompare(b.start_time ?? '99') || a.title.localeCompare(b.title, 'es'),
  );

  let done = 0,
    pending = 0,
    total = 0,
    minutes = 0;
  for (const item of items) {
    minutes += plannedMinutes(item);
    if (item.status === 'completed') {
      done++;
      total++;
    } else {
      if (item.status !== 'missed') pending++;
      if (
        item.status === 'missed' ||
        day < now.day ||
        (!future && (!item.start_time || item.start_time <= now.time))
      )
        total++;
    }
  }
  let kind;
  if (future) kind = 'future';
  else if (total) kind = 'scored';
  else if (pending) kind = 'waiting';
  else if (!items.length && day < now.day) kind = 'missing';
  else kind = 'rest';
  return { day, items, done, pending, total, percent: percentage(done, total), minutes, kind };
}

export function summarize(days) {
  let done = 0,
    total = 0,
    pending = 0,
    minutes = 0,
    recorded = 0;
  const seen = new Set();
  for (const day of days) {
    if (day.kind === 'future' || seen.has(day.day)) continue;
    seen.add(day.day);
    done += day.done;
    total += day.total;
    pending += day.pending;
    minutes += day.minutes;
    if (day.total) recorded++;
  }
  return { done, total, percent: percentage(done, total), pending, minutes, recorded };
}

export function plannedMinutes(item) {
  if (item.goal) return item.goal.minutes;
  if (!item.start_time || !item.end_time) return 0;
  return Math.max(0, minuteOfDay(item.end_time) - minuteOfDay(item.start_time));
}

// A reminder without an end time stays current until the next scheduled start.
// This window is for display only and never adds time to a goal.
export function dayClock(items, time) {
  const minute = minuteOfDay(time);
  const timed = items.filter((i) => i.start_time);
  const slots = timed.map((item) => {
    const start = minuteOfDay(item.start_time);
    const next = timed.find((i) => i.start_time > item.start_time);
    const end = Math.min(
      1440,
      plannedMinutes(item) ? start + plannedMinutes(item) : next ? minuteOfDay(next.start_time) : 1440,
    );
    return { item, start, end };
  });
  const pending = slots.filter((s) => s.item.status === 'pending');
  const current = pending.filter((s) => s.start <= minute && minute < s.end).at(-1);
  const next = pending.find((s) => s.start > minute);
  const past = pending.filter((s) => s.end <= minute);
  return { minute, slots, current, next, past };
}

const messages = [
  'Hay que SER para poder HACER y por consecuencia TENER.',
  '¿Qué decisión de hoy te gustaría agradecerte mañana?',
  'Cada vez que vuelves, practicas la persona que quieres ser.',
  'De todo lo que imaginaste para tu vida, ¿qué cabe en los próximos diez minutos?',
  'Tu punto de partida también merece una foto. Algún día querrás volver a verlo.',
  'Mejoremos las consecuencias.',
  'Elige una promesa pequeña que puedas cumplirte hoy.',
  '¿Qué haces ahora con facilidad que antes te daba miedo intentar?',
  'También hay días para recuperar fuerzas. Son parte del ascenso.',
  'Hoy puedes darle un lugar en tu agenda a algo que llevas tiempo soñando.',
  'Lo que repites en silencio también cambia tu historia.',
  'Si ayer fue difícil, hoy puedes empezar con algo sencillo.',
  '¿Qué quieres poder hacer dentro de un año? Practica una parte hoy.',
  'La confianza en ti también se construye cumpliendo pequeñas promesas.',
  'Cuando el camino parezca largo, recuerda hasta dónde has llegado.',
  'Dale a tu propósito unos minutos de atención completa.',
  '¿Qué aprendiste en tu último intento que puedas usar hoy?',
  'Una pausa puede ayudarte a elegir mejor tu siguiente paso.',
  'Tu primera versión de algo puede ser imperfecta. Dale espacio para existir.',
  '¿Qué parte de tu rutina te hace sentir más cerca de quien quieres ser?',
  'Hoy también cuenta lo que haces por cuidar de ti.',
  'Hay sueños que empiezan con cinco minutos y un poco de curiosidad.',
  'Haz algo que te gustaría recordar cuando leas tu diario dentro de un año.',
  'Volver después de una pausa es una forma de constancia.',
  '¿Qué puedes dejar preparado hoy para que mañana sea más fácil empezar?',
  'El tiempo que eliges dedicarte también dice cuánto te valoras.',
  'Hoy puedes intentar de otra manera eso que ayer se te resistió.',
  'Detente un momento y reconoce algo que ya cambió en ti.',
  'Cada práctica te permite descubrir algo nuevo de lo que eres capaz.',
  '¿Qué sueño tuyo merece un espacio en este día?',
  'La vida que quieres también sucede mientras la construyes.',
];

export function dailyPurpose(day, goals) {
  const index = Math.floor(civilDate(day).getTime() / 86400000);
  const active = goals.filter((g) => g.started_on && g.started_on <= day && !g.finished_on);
  const pick = (list) => (list.length ? list[((index % list.length) + list.length) % list.length] : null);
  return { message: pick(messages), goal: pick(active)?.title || '' };
}

// Use only plans already in force on the requested civil date.
export function historyFor(plans = [], day) {
  const versions = new Map();
  for (const row of plans) {
    const key = row.kind + '/' + row.ref;
    if (row.day <= day && (!versions.has(key) || versions.get(key).day < row.day)) versions.set(key, row);
  }
  const routines = new Map(),
    practices = new Map();
  for (const { kind, plan: a } of versions.values()) {
    if (kind === 'activities') {
      const g = versions.get('ascenso_goals/' + a.goal_id)?.plan;
      if (!a.active || g?.finished_on || a.start_date > day || (a.end_date && a.end_date < day)) continue;
      routines.set(a.id, a);
    } else if (
      a.activity &&
      a.started_on &&
      a.started_on <= day &&
      !a.finished_on &&
      a.practice_enabled !== false
    )
      practices.set(a.id, a);
  }
  return { routines, practices };
}

// La última excepción aplicable gana. Un cambio permanente actualiza la rutina
// base, pero también debe reemplazar la captura ya creada el día del cambio.
export function applyHours(item, hours) {
  if (!hours) return;
  item.flexible = true;
  for (let n = hours.length - 1; n >= 0; n--) {
    const h = hours[n];
    if (h.ref !== String(item.activity_id) || item.day < h.day || (h.until_day && item.day > h.until_day))
      continue;
    if (!h.until_day && item.day > h.day) return;
    item.start_time = h.starts.slice(0, 5);
    item.end_time = h.ends.slice(0, 5);
    if (item.goal)
      item.goal = { ...item.goal, minutes: minuteOfDay(item.end_time) - minuteOfDay(item.start_time) };
    return;
  }
}

export function realMinutes(start, end) {
  const delta = minuteOfDay(end) - minuteOfDay(start);
  return delta < 0 ? delta + 1440 : delta;
}
