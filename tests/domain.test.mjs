import test from 'node:test';
import assert from 'node:assert/strict';
import {
  realMinutes,
  applyHours,
  dayClock,
  plannedMinutes,
  mexicoNow,
  shift,
  weekday,
  weekStart,
  snapshotRows,
  buildDay,
  summarize,
} from '../domain.js';

const today = '2026-03-02'; // Monday
const now = { day: today, time: '10:00' };
const past = '2026-03-01';
const next = '2026-03-03';
const routine = {
  id: 'a',
  title: 'Prueba',
  active: true,
  start_time: '10:00:00',
  end_time: '10:45:00',
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  pillars: ['MIND', 'TECH', 'MIND'],
};
const later = { ...routine, id: 'b', start_time: '11:00', end_time: '11:30' };
const makeLog = (day, status, activity = routine) => ({
  ...snapshotRows(day, [activity], [], 'user')[0],
  status,
});

test('el reloj de México cambia de fecha y de año a medianoche local', () => {
  assert.deepEqual(mexicoNow(new Date('2026-01-01T05:59:59Z')), { day: '2025-12-31', time: '23:59' });
  assert.deepEqual(mexicoNow(new Date('2026-01-01T06:00:00Z')), { day: '2026-01-01', time: '00:00' });
  assert.deepEqual(mexicoNow(new Date('2026-07-01T01:00:00+09:00')), { day: '2026-06-30', time: '10:00' });
});

test('fechas civiles, años bisiestos y semanas de lunes a domingo', () => {
  assert.equal(shift('2024-02-28', 1), '2024-02-29');
  assert.equal(shift('2026-03-01', -1), '2026-02-28');
  assert.equal(shift('2025-12-31', 1), '2026-01-01');
  assert.equal(weekday(past), 7);
  assert.equal(weekday(today), 1);
  assert.equal(weekStart(today), today);
  assert.equal(weekStart('2026-01-04'), '2025-12-29');
});

test('rechaza fechas inexistentes y desplazamientos no enteros', () => {
  for (const value of ['2026-02-29', '2026-13-01', '', '2025-4-2', null, '0000-01-01']) {
    assert.throws(() => weekday(value), RangeError);
    assert.throws(() => buildDay(value, [], [], now), RangeError);
  }
  assert.throws(() => shift(today, 0.5), RangeError);
  assert.throws(() => shift('9999-12-31', 1), RangeError);
});

test('recurrencia activa por día de semana y límites de vigencia inclusivos', () => {
  const activities = [
    { ...routine, start_date: today, end_date: today, weekdays: [1] },
    { ...routine, id: 'b', active: false },
    { ...routine, id: 'c', weekdays: [7] },
    { ...routine, id: 'd', start_date: next },
    { ...routine, id: 'e', end_date: past },
  ];
  const rows = snapshotRows(today, activities, [], 'user');
  assert.deepEqual(
    rows.map((row) => row.activity_id),
    ['a'],
  );
  assert.deepEqual(
    buildDay(next, activities, [], now).items.map((row) => row.activity_id),
    ['d'],
  );
});

test('las capturas no duplican instancias ni sobrescriben registros previos', () => {
  const completed = Object.freeze({ ...makeLog(today, 'completed'), notes: 'Texto original' });
  const agenda = [routine, later, later];
  const existing = [completed, makeLog(past, 'skipped', later)];
  const rows = snapshotRows(today, agenda, existing, 'user');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].activity_id, 'b');
  assert.equal(rows[0].user_id, 'user');
  assert.equal(rows[0].status, 'pending');
  assert.deepEqual(snapshotRows(today, agenda, [...rows, ...existing], 'user'), []);
  assert.equal(buildDay(today, agenda, [...existing, completed], now).items.length, 2);
});

test('editar o archivar una rutina conserva la captura de hoy y el pasado', () => {
  const logs = [makeLog(past, 'completed'), makeLog(today, 'pending')];
  const edited = [{ ...routine, title: 'Otro', start_time: '15:00', end_time: null, pillars: [] }];
  const archived = [{ ...routine, active: false }];
  const history = buildDay(past, archived, logs, now);
  assert.deepEqual(history.items, [
    {
      activity_id: 'a',
      title: 'Prueba',
      status: 'completed',
      day: past,
      start_time: '10:00',
      end_time: '10:45',
      pillars: ['MIND', 'TECH'],
    },
  ]);
  assert.equal(history.total, 1);
  assert.equal(buildDay(today, edited, logs, now).items[0].title, 'Prueba');
  assert.equal(buildDay(next, edited, logs, now).items[0].title, 'Otro');
  assert.equal(buildDay(next, archived, logs, now).items.length, 0);
});

test('los registros antiguos permanecen sin hora ante notas libres o desconocidas', () => {
  for (const notes of [null, 'Nota', '{texto', '{"start_time":"08:00"}', '{"josue_snapshot":2}']) {
    const log = { ...makeLog(past, 'completed'), notes };
    const history = buildDay(past, [routine], [log], now);
    assert.equal(history.items[0].start_time, null);
    assert.equal(history.minutes, 0);
    assert.equal(history.percent, 100);
  }
});

test('el día vacío, la fecha sin evidencia y el cero real se distinguen', () => {
  const missing = buildDay(past, [routine], [], now);
  assert.equal(missing.kind, 'missing');
  assert.equal(missing.percent, null);
  assert.deepEqual(missing.items, []);
  const empty = buildDay(today, [], [], now);
  assert.equal(empty.kind, 'rest');
  assert.equal(empty.percent, null);
  const zero = buildDay(past, [], [makeLog(past, 'pending')], now);
  assert.equal(zero.kind, 'scored');
  assert.equal(zero.percent, 0);
});

test('solo cuenta lo que ya comenzó o se completó anticipadamente', () => {
  const agenda = [later, routine];
  const waiting = buildDay(today, agenda, [], { ...now, time: '09:59' });
  assert.equal(waiting.kind, 'waiting');
  assert.equal(waiting.percent, null);
  const current = buildDay(today, agenda, [], now);
  assert.deepEqual(
    current.items.map((row) => row.activity_id),
    ['a', 'b'],
  );
  assert.equal(current.pending, 2);
  assert.equal(current.total, 1);
  assert.equal(current.percent, 0);
  assert.equal(current.minutes, 75);
  const early = buildDay(today, agenda, [makeLog(today, 'completed', later)], now);
  assert.equal(early.percent, 50);
  assert.equal(early.done, 1);
  assert.equal(early.total, 2);
});

test('marcar, desmarcar y migrar omisiones corrigen una misma instancia', () => {
  const day = (status) => buildDay(today, [routine], [makeLog(today, status)], now);
  assert.equal(day('completed').percent, 100);
  assert.equal(day('pending').percent, 0);
  assert.equal(day('skipped').items[0].status, 'missed');
  assert.equal(day('skipped').percent, 0);
});

test('las proyecciones futuras no afectan el resumen ni usan estados registrados', () => {
  const future = buildDay(next, [routine], [makeLog(next, 'completed')], now);
  assert.equal(future.kind, 'future');
  assert.equal(future.total, 0);
  assert.equal(future.percent, null);
  assert.equal(future.items[0].status, 'pending');
  assert.equal(future.minutes, 45);
  assert.deepEqual(summarize([future]), {
    done: 0,
    total: 0,
    percent: null,
    pending: 0,
    minutes: 0,
    recorded: 0,
  });
});

test('el resumen pondera por actividades y incluye faltas y excluye fechas repetidas y días vacíos', () => {
  const previous = buildDay(past, [], [makeLog(past, 'completed'), makeLog(past, 'skipped', later)], now);
  const current = buildDay(today, [routine, later], [], { ...now, time: '11:01' });
  const missing = buildDay('2026-02-28', [], [], now);
  assert.deepEqual(summarize([previous, previous, current, missing]), {
    done: 1,
    total: 4,
    percent: 25,
    pending: 2,
    minutes: 150,
    recorded: 2,
  });
});

test('reloj de 24 horas muestra la ventana vigente y respeta el fin y las correcciones', () => {
  const morning = { start_time: '07:00', end_time: '08:00', status: 'completed' };
  const reminder = { start_time: '16:00', status: 'pending' };
  const exercise = { start_time: '19:00', end_time: '19:45', status: 'pending' };
  const items = [morning, reminder, exercise];
  assert.equal(dayClock(items, '06:00').next.item, reminder);
  assert.equal(dayClock(items, '18:59').current.item, reminder);
  assert.equal(plannedMinutes(reminder), 0);
  assert.equal(dayClock(items, '19:00').current.item, exercise);
  assert.equal(plannedMinutes(exercise), 45);
  assert.equal(dayClock(items, '19:45').current, undefined);
  assert.equal(dayClock(items, '19:45').past.length, 2);
  exercise.status = 'missed';
  assert.equal(dayClock(items, '19:05').current, undefined);
});

test('separar una falta de un descanso y conservar el enlace de la captura', () => {
  const [row] = snapshotRows(today, [{ ...routine, goal_id: 'g' }], [], 'u');
  assert.equal(row.goal_id, 'g');
  const view = buildDay(today, [], [{ ...row, missed: true }], now);
  assert.equal(view.pending, 0);

  assert.equal(view.percent, 0);
  assert.equal(view.items[0].goal_id, 'g');
});

test('la frase es estable por fecha y solo muestra metas activas', async () => {
  const { dailyPurpose } = await import('../domain.js');
  const goals = [
    { title: 'Antes', started_on: '2020-01-01', finished_on: today },
    { title: 'Después' },
    { title: 'Actual', started_on: today },
  ];
  const messages = new Set();
  for (let i = 0; i < 31; i++) {
    const date = shift(today, i);
    const purpose = dailyPurpose(date, goals);
    assert.equal(purpose.goal, 'Actual');
    assert.equal(purpose.message, dailyPurpose(date, []).message);
    messages.add(purpose.message);
  }
  assert.equal(messages.size, 31);
  assert.equal(dailyPurpose(today, []).goal, '');
});

test('el horario vigente distingue días libres de días programados sin abrir la agenda', async () => {
  const { historyFor } = await import('../domain.js');
  const initial = {
    kind: 'activities',
    ref: 'a',
    day: '2027-01-01',
    plan: { ...routine, weekdays: [1, 2, 3, 4, 5] },
  };
  const plans = [initial, { ...initial, day: '2027-01-05', plan: { ...initial.plan, active: false } }];
  const projections = (d) => snapshotRows(d, [...historyFor(plans, d).routines.values()], [], 'u');
  assert.equal(projections('2026-12-31').length, 0);
  assert.equal(projections('2027-01-02').length, 0);
  assert.equal(projections('2027-01-03').length, 0);
  const monday = '2027-01-04';
  assert.equal(
    buildDay(monday, [], projections(monday), { day: '2027-01-06', time: '10:00' }).items[0].status,
    'missed',
  );
  assert.equal(projections('2027-01-05').length, 0);
});

test('la excepción respeta fechas, prioridad y retorno a la rutina', () => {
  const base = { activity_id: 'a', start_time: '09:00', end_time: '10:00' };
  const range = { ref: 'a', day: '2027-01-04', until_day: '2027-01-09', starts: '11:00', ends: '11:40' };
  const hours = [range, { ...range, day: '2027-01-05', until_day: '2027-01-05', starts: '10:00' }];
  function start(day) {
    const item = { ...base, day: '2027-01-0' + day };
    applyHours(item, hours);
    return item.start_time;
  }
  assert.deepEqual([3, 4, 5, 6].map(start), ['09:00', '11:00', '10:00', '11:00']);
  hours.push({ ...range, day: '2027-01-07', until_day: null, starts: '09:00' });
  assert.equal(start(8), '09:00');
  assert.equal(realMinutes('23:40', '00:25'), 45);
});
