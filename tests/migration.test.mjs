import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';

const root = new URL('../supabase/', import.meta.url);
const verify = await readFile(new URL('verify.sql', root), 'utf8');
const migration = await readFile(new URL('migrations/001_routine_options.sql', root), 'utf8');
test('informe y migración en PostgreSQL local sin cambios de datos ni permisos', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const run = async (sql) => (await db.exec(sql)).find((r) => r.rows.length > 0)?.rows;
  const report = async () => {
    const rows = await run(verify);
    assert.equal(rows.length, 5);
    return rows.find((x) => x.tabla === 'activities');
  };
  async function rejected(sql, regex) {
    await assert.rejects(() => db.exec(sql), regex);
    await db.exec('ROLLBACK');
  }
  assert.equal((await report()).existe, false);
  t.diagnostic('ok: informe de esquema ausente');
  await db.exec(`
 create role anon;
 create role authenticated;
 create table profiles (user_id uuid primary key, timezone text);
 create table schedule_templates (id int primary key,user_id uuid not null,name text);
 create table activities (id int primary key,user_id uuid not null,title text,start_time time,end_time time,weekdays int[],active boolean);
 create table activity_logs (user_id uuid,activity_id int references activities(id), day date, status text, title_snapshot text,notes text,primary key(user_id,activity_id,day));
 create table daily_logs (user_id uuid, day date, notes text, updated_at timestamptz, primary key(user_id,day));
 insert into activities (id,user_id,title) values (1,gen_random_uuid(),'synthetic_private_data');
 grant select on activities to authenticated;
 create policy own_rows on activities to authenticated
   using (user_id = current_setting('test.uid')::uuid)
   with check (user_id = current_setting('test.uid')::uuid);
 alter table profiles enable row level security;
 alter table schedule_templates enable row level security;
 alter table activity_logs enable row level security;
 alter table daily_logs enable row level security;
 `);
  const before = await report();
  assert.equal(before.existe, true);
  assert.equal(before.rls, false);
  assert.equal(before.permisos_sql.anon.select, false);
  assert.equal(before.permisos_sql.authenticated.select, true);
  assert.equal(before.politicas.length, 1);
  assert.ok(!JSON.stringify(before).includes('synthetic_private_data'));
  assert.equal(before.campos_faltantes.length, 0);
  t.diagnostic('ok: informe detecta RLS desactivado, políticas y permisos sin contenido');
  await rejected(migration, /RLS/);
  assert.equal((await report()).columnas.pillars, undefined);
  t.diagnostic('ok: rechazo sin RLS');
  await db.exec(
    'alter table activities enable row level security; alter table activities add column end_date text;',
  );
  await rejected(migration, /incompatible/);
  assert.equal((await report()).columnas.pillars, undefined);
  assert.equal((await report()).columnas.end_date, 'text');
  t.diagnostic('ok: rechazo con tipo incompatible y rollback completo');
  await db.exec(
    'alter table activities drop column end_date; alter table activities add constraint josue_dates_v1 check (true);',
  );
  await rejected(migration, /restricción/);
  assert.equal((await report()).columnas.pillars, undefined);
  await db.exec('alter table activities drop constraint josue_dates_v1;');
  t.diagnostic('ok: rechazo de restricción incompatible');
  await db.exec(migration);
  const after = await report();
  assert.deepEqual(after.politicas, before.politicas);
  assert.deepEqual(after.permisos_sql, before.permisos_sql);
  assert.equal(after.columnas.pillars, 'text[]');
  assert.equal(after.columnas.start_date, 'date');
  assert.equal(after.columnas.end_date, 'date');
  assert.equal(
    (
      await run(
        "select * from activities where title='synthetic_private_data' and pillars is null and start_date is null and end_date is null",
      )
    ).length,
    1,
  );
  t.diagnostic('ok: migración conserva datos y seguridad');
  await db.exec(migration);
  assert.deepEqual(await report(), after);
  t.diagnostic('ok: migración repetible');
  await db.exec(
    "insert into activities(id,user_id,pillars,start_date,end_date) values (2,gen_random_uuid(),array['BODY','INNER SELF'],'2026-01-01','2026-01-01'),(3,gen_random_uuid(),'{}','2026-01-01',null)",
  );
  t.diagnostic('ok: admite pilares, un solo día, rango abierto y selección vacía');
  await rejected(
    "insert into activities (id,user_id,pillars) values (4,gen_random_uuid(),array['OTHER'])",
    /josue_pillars_v1/,
  );
  await rejected(
    'insert into activities (id,user_id,pillars) values (4,gen_random_uuid(),array[NULL]::text[])',
    /josue_pillars_v1/,
  );
  await rejected(
    "insert into activities (id,user_id,pillars) values (4,gen_random_uuid(),array[['BODY']])",
    /josue_pillars_v1/,
  );
  await rejected(
    "insert into activities (id,user_id,start_date,end_date) values (4,gen_random_uuid(),'2026-02-02','2026-01-01')",
    /josue_dates_v1/,
  );
  t.diagnostic('ok: rechazo de pilares inválidos, NULL internos, multidimensión y rango invertido');
  // Ejercicio local de una política sintética. No indica qué políticas tiene Supabase.
  const own = (await run('select user_id from activities where id = 1'))[0].user_id;
  const other = (await run('select user_id from activities where id = 2'))[0].user_id;
  await db.exec('set role anon');
  await assert.rejects(() => db.exec('select user_id from activities'), /permission denied/);
  await db.exec('reset role; set role authenticated;');
  for (const id of [own, other]) {
    await db.query("select set_config('test.uid', $1, false)", [id]);
    assert.deepEqual(await run('select user_id from activities'), [{ user_id: id }]);
  }
  t.diagnostic('ok: una política de prueba sigue aislando dos usuarios locales');
});
