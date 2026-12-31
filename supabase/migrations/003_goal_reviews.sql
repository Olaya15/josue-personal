-- Proyecto Ascenso: fechas de revisión y tiempo de la rutina.
-- Ejecutar una vez, después de 002_goals.sql. No cambia registros existentes.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '5s';

do $$
begin
  if (select count(*) from pg_class where oid in (
      'public.activities'::regclass, 'public.activity_logs'::regclass,
      'public.ascenso_goals'::regclass, 'public.ascenso_entries'::regclass
    ) and relrowsecurity) <> 4 then
    raise exception 'Revisa las políticas RLS de rutina y metas antes de continuar.';
  end if;
end $$;

alter table public.ascenso_goals
  alter column target_minutes drop not null,
  alter column activity drop not null,
  alter column start_time drop not null,
  alter column minutes drop not null,
  alter column weekdays drop not null,
  add column starting_point text check (length(starting_point) <= 1200),
  add column practice_enabled boolean not null default true;

alter table public.activities
  add column goal_id uuid,
  add foreign key (user_id, goal_id) references public.ascenso_goals(user_id, id);
alter table public.activity_logs
  add column goal_id uuid,
  add column actual_minutes integer check (actual_minutes between 0 and 1440),
  add column missed boolean not null default false,
  add foreign key (user_id, goal_id) references public.ascenso_goals(user_id, id);
create index ascenso_log_goal on public.activity_logs (user_id, goal_id, day) where goal_id is not null;

create table public.ascenso_reviews (
  user_id uuid not null,
  goal_id uuid not null,
  day date not null,
  reflection text not null check (length(btrim(reflection)) between 1 and 2000),
  primary key (user_id,goal_id,day),
  foreign key (user_id,goal_id) references public.ascenso_goals(user_id,id) on delete cascade
);
alter table public.ascenso_reviews enable row level security;
revoke all on public.ascenso_reviews from public, anon, authenticated;
grant select, insert, update on public.ascenso_reviews to authenticated;
create policy own_reviews on public.ascenso_reviews for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

notify pgrst, 'reload schema';
commit;
