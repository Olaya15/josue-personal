import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';

test('metas y minutos aislados por cuenta, incluso al enlazar registros', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as 'select current_setting(''test.uid'')::uuid';
    grant usage on schema auth to authenticated;
    insert into auth.users values (gen_random_uuid()), (gen_random_uuid());
  `);
  const [first, second] = (await db.query('select id from auth.users')).rows;
  await db.exec(await readFile(new URL('../supabase/migrations/002_goals.sql', import.meta.url), 'utf8'));
  await db.exec(`
    create table activities(user_id uuid,id uuid default gen_random_uuid());
    create table activity_logs(user_id uuid, day date);
    alter table activities enable row level security;
    alter table activity_logs enable row level security;
    grant insert on activities,activity_logs to authenticated;
    create policy own on activities for insert with check (user_id=auth.uid());
    create policy own on activity_logs for insert with check (user_id=auth.uid());
  `);
  await db.exec(
    await readFile(new URL('../supabase/migrations/003_goal_reviews.sql', import.meta.url), 'utf8'),
  );
  await db.exec(
    await readFile(new URL('../supabase/migrations/004_review_photos.sql', import.meta.url), 'utf8'),
  );
  await db.exec(
    await readFile(new URL('../supabase/migrations/005_review_indicators.sql', import.meta.url), 'utf8'),
  );
  await db.exec(
    await readFile(new URL('../supabase/migrations/006_schedule_history.sql', import.meta.url), 'utf8'),
  );
  await db.exec('set role anon');
  for (const table of ['ascenso_goals', 'ascenso_entries', 'ascenso_reviews', 'ascenso_plans'])
    await assert.rejects(db.query('select * from ' + table), /permission denied/);
  await db.exec(`set role authenticated; set test.uid = '${first.id}'`);
  const goal = (
    await db.query(
      `insert into ascenso_goals
    (user_id,title,area,activity,target_minutes,due_date,start_time,minutes,weekdays,started_on)
    values ($1,'Meta','ART','Dibujo',300,current_date,'10:00',15,'{1,2}',current_date) returning id`,
      [first.id],
    )
  ).rows[0];
  const insert = `insert into ascenso_entries(user_id,goal_id,day,status,actual_minutes) values ($1,$2,current_date,'completed',20)
    on conflict(user_id,goal_id,day) do update set actual_minutes=30`;
  await db.query(insert, [first.id, goal.id]);
  await db.query(insert, [first.id, goal.id]);
  assert.equal(
    (await db.query('select sum(actual_minutes) as minutes from ascenso_entries')).rows[0].minutes,
    30,
  );
  await db.query(
    "insert into ascenso_goals(user_id,title,area,due_date,practice_enabled) values ($1,'Nueva','ART',current_date,false)",
    [first.id],
  );
  const links = [
    "insert into ascenso_reviews values ($1,$2,current_date,'Mi avance','data:image/jpeg;base64,AAAA','[]')",
    'insert into activities(user_id,goal_id) values ($1,$2)',
    'insert into activity_logs(user_id,goal_id,day,actual_minutes) values ($1,$2,current_date,30)',
  ];
  for (const query of links) await db.query(query, [first.id, goal.id]);
  assert.equal((await db.query('select * from ascenso_plans')).rows.length, 3);
  await db.exec(`set test.uid = '${second.id}'`);
  for (const table of ['ascenso_goals', 'ascenso_entries', 'ascenso_reviews', 'ascenso_plans']) {
    assert.equal((await db.query('select * from ' + table)).rows.length, 0);
    assert.equal((await db.query('update ' + table + ' set user_id=user_id')).affectedRows, 0);
  }
  for (const query of links) {
    await assert.rejects(db.query(query, [first.id, goal.id]), /row-level security/);
    await assert.rejects(db.query(query, [second.id, goal.id]), /foreign key/);
  }
  await assert.rejects(db.query(insert, [first.id, goal.id]), /row-level security/);
  await assert.rejects(db.query(insert, [second.id, goal.id]), /foreign key/);
});
