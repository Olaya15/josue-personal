import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../data.js';

const user = 'test-account';
const today = '2026-01-05';
const activity = {
  id: 'a',
  user_id: user,
  title: 'Actividad A',
  active: true,
  weekdays: [1],
  start_time: '12:00',
  end_time: null,
};
const log = {
  user_id: user,
  activity_id: activity.id,
  day: today,
  status: 'completed',
  title_snapshot: 'Título original',
  notes: 'Texto previo',
};

// Record the requests at the JS client boundary. No credentials or live data.
function client(respond) {
  const calls = [];
  function from(table) {
    const call = { table, filters: {}, order: [] };
    calls.push(call);
    return {
      select(columns) {
        call.columns = columns;
        return this;
      },
      not() {
        return this;
      },
      order(column) {
        call.order.push(column);
        return this;
      },
      eq(field, value) {
        call.filters[field] = value;
        return this;
      },
      gte(field, value) {
        call.from = [field, value];
        return this;
      },
      lte(field, value) {
        call.to = [field, value];
        return this;
      },
      range(start, end) {
        call.range = [start, end];
        return this;
      },
      insert(values) {
        call.insert = values;
        return this;
      },
      update(values) {
        call.update = values;
        return this;
      },
      upsert(values, options) {
        call.upsert = values;
        call.options = options;
        return this;
      },
      single() {
        call.single = true;
        return this;
      },
      then(resolve, reject) {
        Promise.resolve(respond(call)).then(resolve, reject);
      },
    };
  }
  return { calls, store: createStore({ from }, user) };
}

test('load captura solo hoy y conserva un check simultáneo de otro dispositivo', async () => {
  let inserted = false;
  const { store, calls } = client((call) => {
    if (call.table === 'activities') return { data: [activity] };
    if (call.table === 'daily_logs') return { data: [{ user_id: user, day: today, notes: 'Prueba' }] };
    if (call.upsert) {
      inserted = true;
      return { data: null };
    }
    return { data: inserted ? [log] : [] };
  });
  const first = await store.load('2026-01-01', '2026-01-10', today);
  assert.deepEqual(first.logs, [log]);
  assert.deepEqual(first.notes, { [today]: 'Prueba' });
  assert.equal(first.extended, true);
  await store.load(today, today, today);
  const writes = calls.filter((c) => c.upsert);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].upsert.length, 1);
  assert.deepEqual(writes[0].options, { onConflict: 'user_id,activity_id,day', ignoreDuplicates: true });
  const [pending] = writes[0].upsert;
  assert.equal(pending.day, today);
  assert.equal(pending.user_id, user);
  assert.equal(pending.status, 'pending');
  assert.equal(pending.title_snapshot, activity.title);
  for (const read of calls.filter((c) => !c.upsert)) assert.equal(read.filters.user_id, user);
  assert.deepEqual(calls.find((c) => c.table === 'daily_logs').to, ['day', '2026-01-10']);
});

test('las consultas históricas y futuras son de solo lectura y admiten el esquema inicial', async () => {
  const { store, calls } = client((call) => {
    if (call.columns?.includes('pillars')) return { error: { code: '42703' }, status: 400 };
    return { data: call.table === 'activities' ? [activity] : [] };
  });
  for (const day of ['2025-12-29', '2026-01-12']) {
    const result = await store.load(day, day, today);
    assert.equal(result.extended, false);
    assert.deepEqual(result.activities, [activity]);
    assert.deepEqual(result.logs, []);
  }
  assert.equal(calls.filter((c) => c.columns?.includes('pillars')).length, 1);
  await assert.rejects(store.saveActivity('a', { ...activity, pillars: ['MIND'] }), /Faltan campos/);
  assert.ok(calls.every((c) => !c.upsert && !c.insert && !c.update));
});

test('desmarcar y completar actualizan únicamente el estado de la misma instancia', async () => {
  const { store, calls } = client((call) => ({ data: { ...log, ...call.update } }));
  for (const status of ['pending', 'pending', 'completed', 'completed']) {
    const row = await store.setStatus('a', today, status);
    const call = calls.at(-1);
    assert.deepEqual(call.filters, { user_id: user, activity_id: 'a', day: today });
    assert.deepEqual(call.update, { status });
    assert.equal(call.single, true);
    assert.equal(row.notes, log.notes);
    assert.equal(row.title_snapshot, log.title_snapshot);
  }
  await assert.rejects(store.setStatus('a', today, 'other'), /Estado/);
  await assert.rejects(store.setStatus('a', today, 'skipped'), /Estado/);
  assert.equal(calls.length, 4);
});

test('editar y archivar exigen el propietario, las notas tienen una sola fila por día', async () => {
  const { store, calls } = client((call) => ({ data: { ...activity, ...call.update } }));
  const fields = { ...activity, user_id: 'other', active: false, pillars: ['BODY'], start_date: today };
  await store.saveActivity(null, fields);
  assert.equal(calls[0].insert.user_id, user);
  assert.equal(calls[0].insert.id, undefined);
  assert.equal(calls[0].insert.active, undefined);
  await store.saveActivity('a', fields);
  assert.deepEqual(calls[1].filters, { user_id: user, id: 'a' });
  assert.equal(calls[1].update.user_id, undefined);
  assert.deepEqual(calls[1].update.pillars, ['BODY']);
  assert.equal(calls[1].update.start_date, today);
  await store.setActive('a', false);
  assert.deepEqual(calls[2].filters, { user_id: user, id: 'a' });
  assert.deepEqual(calls[2].update, { active: false });
  await store.saveNote(today, 'Nota');
  assert.equal(calls[3].options.onConflict, 'user_id,day');
  assert.equal(calls[3].upsert.user_id, user);
  assert.equal(calls[3].upsert.day, today);
  assert.equal(calls[3].upsert.notes, 'Nota');
});

test('no se confirma una escritura sin filas ni se ocultan errores de permisos o de red', async () => {
  assert.throws(() => createStore({}, null), /sesión/);
  const missing = client(() => ({ data: null }));
  await assert.rejects(missing.store.setStatus('a', today, 'completed'), /No se encontró/);
  const unchanged = client(() => ({ data: log }));
  await assert.rejects(unchanged.store.setStatus('a', today, 'pending'), /No se confirmó/);
  const expired = client(() => ({ error: { code: 'PGRST301' }, status: 401 }));
  await assert.rejects(expired.store.load(today, today, today), /sesión/);
  assert.equal(expired.calls.filter((c) => c.table === 'activities').length, 1);
  const disconnected = client(() => Promise.reject(new Error('Network error')));
  await assert.rejects(disconnected.store.saveNote(today, 'Nota'), /conexión/);
  const other = client(() => ({ data: [{ ...activity, user_id: 'other' }] }));
  await assert.rejects(other.store.exportAll(), /permisos/);
});

test('la exportación respeta límites menores de 500 y desempata por actividad', async () => {
  const records = Array.from({ length: 503 }, (_, i) => ({ ...log, activity_id: i }));
  const { store, calls } = client((call) => {
    if (call.table !== 'activity_logs') return { data: [], count: 0 };
    const [start] = call.range;
    return { data: records.slice(start, start + 250), count: records.length };
  });
  const result = await store.exportAll();
  assert.deepEqual(result.activity_logs, records);
  assert.equal(result.version, 1);
  assert.ok(Number.isFinite(Date.parse(result.exported_at)));
  for (const key of ['activities', 'profiles', 'schedule_templates', 'daily_logs']) {
    assert.deepEqual(result[key], []);
  }
  assert.ok(calls.every((c) => c.filters.user_id === user));
  const pages = calls.filter((c) => c.table === 'activity_logs');
  assert.deepEqual(
    pages.map((p) => p.range[0]),
    [0, 250, 500],
  );
  for (const page of pages) assert.deepEqual(page.order, ['day', 'activity_id']);
});

test('un cambio en el número de filas interrumpe la exportación incompleta', async () => {
  const { store } = client((call) => ({ data: [log], count: call.range[0] === 0 ? 2 : 3 }));
  await assert.rejects(store.exportAll(), /registros cambiaron/);
});
