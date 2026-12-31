import { snapshotRows } from './domain.js';

const pageSize = 500;
// Within one account each tuple is unique, including days with many activities.
const orderBy = {
  ascenso_hours: ['id'],
  ascenso_plans: ['day', 'kind', 'ref'],
  ascenso_goals: ['id'],
  ascenso_reviews: ['day', 'goal_id'],
  ascenso_entries: ['day', 'goal_id'],
  profiles: ['user_id'],
  schedule_templates: ['id'],
  activities: ['id'],
  activity_logs: ['day', 'activity_id'],
  daily_logs: ['day'],
};
const activityColumns = 'user_id,id,title,start_time,end_time,weekdays,active';
const extensions = ['pillars', 'start_date', 'end_date'];

function failure(status, code) {
  let message = 'No se pudo sincronizar con Supabase. Vuelve a intentarlo.';
  if (status === 0) message = 'No se pudo conectar con Supabase. Revisa tu conexión.';
  if (status === 401 || status === 403 || code === '42501') {
    message = 'La sesión venció o no tiene permisos. Vuelve a iniciar sesión.';
  }
  if (code === 'PGRST116') message = 'No se encontró el registro. Actualiza la agenda.';
  if (code === '23514' || code === '22001')
    message = 'Revisa los datos. El registro no cumple las reglas de la base de datos.';
  if (code === '42703' || code === 'PGRST204')
    message = 'Faltan campos en la base de datos. Revisa la configuración de Supabase.';
  return Object.assign(new Error(message), { status, code });
}

async function request(query) {
  let response;
  try {
    response = await query;
  } catch {
    throw failure(0);
  }
  if (response.error) throw failure(response.status, response.error.code);
  return response;
}

// Create a fresh store after each sign-in. All reads and updates are scoped to
// this account. Supabase must independently enforce ownership through RLS.
export function createStore(db, userId) {
  if (!userId) throw new Error('Inicia sesión para consultar tu agenda.');
  let extended = true;

  async function read(table, columns = '*', from, to, linkedOnly = false) {
    const rows = [];
    let expected;
    while (true) {
      let query = db.from(table).select(columns, { count: 'exact' }).eq('user_id', userId);
      if (linkedOnly) query = query.not('goal_id', 'is', null).eq('status', 'completed');
      if (from && to) query = query.gte('day', from).lte('day', to);
      for (const column of orderBy[table]) query = query.order(column);
      const { data, count } = await request(query.range(rows.length, rows.length + pageSize - 1));
      if (data.some((row) => row.user_id !== userId)) throw failure(403);
      rows.push(...data);
      // Respect API row limits smaller than our requested page. Fail visibly
      // if changes during the export would otherwise leave a truncated file.
      if (count == null) {
        if (data.length < pageSize) break;
      } else {
        expected ??= count;
        if (count !== expected || rows.length > count || (!data.length && rows.length < count)) {
          throw new Error('Los registros cambiaron durante la descarga. Vuelve a intentarlo.');
        }
        if (rows.length === count) break;
      }
    }
    return rows;
  }

  async function readActivities(linked) {
    const columns = activityColumns + (linked ? ',goal_id' : '');
    if (extended) {
      try {
        return await read('activities', [columns, ...extensions].join(','));
      } catch (error) {
        // A deployment without the optional columns still supports the core.
        if (!['42703', 'PGRST204'].includes(error.code)) throw error;
        extended = false;
      }
    }
    return read('activities', columns);
  }

  async function readGoals() {
    try {
      const goals = await read('ascenso_goals');
      const entries = goals.length ? await read('ascenso_entries') : [];
      let reviews;
      try {
        reviews = await read('ascenso_reviews');
      } catch (error) {
        if (['PGRST205', '42P01'].includes(error.code)) return { goals, entries };
        throw error;
      }
      const linkedLogs = goals.length
        ? await read(
            'activity_logs',
            'user_id,day,activity_id,goal_id,status,actual_minutes',
            null,
            null,
            true,
          )
        : [];
      let plans;
      try {
        plans = await read('ascenso_plans');
      } catch (e) {
        if (!['PGRST205', '42P01'].includes(e.code)) throw e;
      }
      let hours;
      if (plans)
        try {
          hours = await read('ascenso_hours');
        } catch (e) {
          if (!['PGRST205', '42P01'].includes(e.code)) throw e;
        }
      return { goals, entries, reviews, linkedLogs, plans, hours };
    } catch (error) {
      if (['PGRST205', '42P01'].includes(error.code)) return { goals: null, entries: [] };
      return { goals: null, entries: [], goalError: error.message };
    }
  }

  async function load(from, to, today) {
    const focus = await readGoals();
    const closed = new Set(focus.goals?.filter((g) => g.finished_on).map((g) => g.id));
    const agenda = await loadAgenda(from, to, today, !!focus.reviews, closed);
    return { ...agenda, ...focus };
  }

  async function loadAgenda(from, to, today, linked, closed) {
    const readLogs = () => read('activity_logs', '*', from, to);
    const [activities, logs, journal] = await Promise.all([
      readActivities(linked),
      readLogs(),
      read('daily_logs', 'user_id,day,notes', from, to),
    ]);
    const notes = Object.fromEntries(journal.map((row) => [row.day, row.notes ?? '']));
    if (from <= today && today <= to) {
      const missing = snapshotRows(
        today,
        activities.filter((a) => !closed.has(a.goal_id)),
        logs,
        userId,
      );
      if (missing.length) {
        await request(
          db.from('activity_logs').upsert(missing, {
            onConflict: 'user_id,activity_id,day',
            ignoreDuplicates: true,
          }),
        );
        // A concurrent device may have already completed one of these rows.
        return { activities, logs: await readLogs(), notes, extended };
      }
    }
    return { activities, logs, notes, extended };
  }

  async function confirm(query) {
    const { data } = await request(query.select().single());
    if (!data) throw failure(406, 'PGRST116');
    if (data.user_id !== userId) throw failure(403);
    return data;
  }

  function saveMissing(snapshot, values) {
    const { user_id, ...fields } = snapshot;
    if (user_id !== userId) throw failure(403);
    return confirm(db.from('activity_logs').insert({ ...fields, ...values, user_id: userId }));
  }

  async function setStatus(activityId, day, status, timing) {
    if (!['pending', 'completed'].includes(status)) throw new Error('Estado inválido.');
    const row = await confirm(
      db
        .from('activity_logs')
        .update(
          timing
            ? {
                status,
                goal_id: timing.goal_id,
                actual_minutes: timing.actual_minutes,
                missed: timing.missed,
                reason: timing.reason,
                ...timing.session,
              }
            : { status },
        )
        .eq('user_id', userId)
        .eq('activity_id', activityId)
        .eq('day', day),
    );
    if (row.status !== status) throw new Error('No se confirmó el cambio de estado. Actualiza la agenda.');
    return row;
  }

  async function saveNote(day, notes) {
    return confirm(
      db.from('daily_logs').upsert(
        {
          user_id: userId,
          day,
          notes,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,day' },
      ),
    );
  }

  async function saveActivity(id, fields) {
    const { title, start_time, end_time, weekdays } = fields;
    const values = { title, start_time, end_time: end_time || null, weekdays };
    if (fields.goal_id !== undefined) values.goal_id = fields.goal_id;
    for (const column of extensions) {
      if (fields[column] === undefined) continue;
      if (!extended) throw failure(400, '42703');
      values[column] = fields[column];
    }
    const table = db.from('activities');
    return confirm(
      id == null
        ? table.insert({ ...values, user_id: userId })
        : table.update(values).eq('user_id', userId).eq('id', id),
    );
  }

  async function setActive(id, active) {
    return confirm(db.from('activities').update({ active }).eq('user_id', userId).eq('id', id));
  }

  async function saveGoal(id, fields) {
    const table = db.from('ascenso_goals');
    return confirm(
      id
        ? table.update(fields).eq('user_id', userId).eq('id', id)
        : table.insert({ ...fields, user_id: userId }),
    );
  }

  async function recordPractice(goalId, day, status, minutes, reason, session) {
    if (!['pending', 'completed', 'missed'].includes(status)) throw new Error('Estado inválido.');
    return confirm(
      db.from('ascenso_entries').upsert(
        {
          user_id: userId,
          goal_id: goalId,
          day,
          status,
          actual_minutes: minutes,
          ...session,
          reason,
        },
        { onConflict: 'user_id,goal_id,day' },
      ),
    );
  }

  function saveReview(goal_id, day, reflection, photo, indicators) {
    return confirm(
      db.from('ascenso_reviews').upsert(
        {
          user_id: userId,
          goal_id,
          day,
          reflection,
          ...(indicators ? { indicators } : {}),
          ...(photo !== undefined ? { photo } : {}),
        },
        { onConflict: 'user_id,goal_id,day' },
      ),
    );
  }
  function yearLogs(year, linked) {
    return read(
      'activity_logs',
      'user_id,day,activity_id,title_snapshot,status' + (linked ? ',missed,actual_minutes,goal_id' : ''),
      year + '-01-01',
      year + '-12-31',
    );
  }

  async function exportAll() {
    const data = { version: 1, exported_at: new Date().toISOString() };
    for (const table of Object.keys(orderBy)) {
      try {
        data[table] = await read(table);
      } catch (error) {
        if (!table.startsWith('ascenso_') || !['PGRST205', '42P01'].includes(error.code)) throw error;
      }
    }
    return data;
  }

  return {
    load,
    reschedule: (fields) => confirm(db.from('ascenso_hours').insert({ ...fields, user_id: userId })),
    saveGoal,
    saveReview,
    recordPractice,
    yearLogs,
    setStatus,
    saveMissing,
    saveNote,
    saveActivity,
    setActive,
    exportAll,
  };
}
