-- Proyecto Ascenso · Metas y registros de práctica. Ejecutar una vez en SQL Editor.
-- Los objetos y permisos se crean juntos. Si ya existen, se cancela la transacción.
begin;
set local search_path = pg_catalog;

create table public.ascenso_goals (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  primary key (user_id, id),
  title text not null check (length(btrim(title)) between 1 and 100),
  area text not null check (area in ('BODY','WEALTH','TECH','PRESENCE','LANGUAGES',
                                     'MIND','DISCIPLINE','INNER SELF','ART')),
  activity text not null check (length(btrim(activity)) between 1 and 100),
  target_minutes integer not null check (target_minutes between 1 and 600000),
  due_date date not null check (due_date between date '1901-01-01' and date '9998-12-31'),
  start_time time not null check (start_time < time '24:00'),
  minutes integer not null check (minutes between 1 and 1440),
  weekdays integer[] not null check (cardinality(weekdays) between 1 and 7 and
    array_ndims(weekdays) = 1 and weekdays <@ array[1,2,3,4,5,6,7]),
  started_on date,
  finished_on date,
  check (finished_on is null or (started_on is not null and finished_on >= started_on))
);

create table public.ascenso_entries (
  user_id uuid not null,
  goal_id uuid not null,
  day date not null,
  primary key (user_id, goal_id, day),
  foreign key (user_id, goal_id) references public.ascenso_goals(user_id, id) on delete cascade,
  status text not null check (status in ('completed','missed','skipped','pending')),
  actual_minutes integer not null check (actual_minutes between 0 and 1440),
  check ((status = 'completed') = (actual_minutes > 0))
);

alter table public.ascenso_goals enable row level security;
alter table public.ascenso_entries enable row level security;
revoke all on public.ascenso_goals, public.ascenso_entries from public, anon, authenticated;
grant select, insert, update on public.ascenso_goals, public.ascenso_entries to authenticated;
create policy own_goals on public.ascenso_goals for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_entries on public.ascenso_entries for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

notify pgrst, 'reload schema';
commit;
