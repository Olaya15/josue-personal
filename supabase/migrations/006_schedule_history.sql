-- Ejecutar una vez tras 005. Conserva el último plan de cada día de CDMX.
begin;
set local lock_timeout='5s';
alter table public.activity_logs add column reason text check(length(reason)<=500);
alter table public.ascenso_entries add column reason text check(length(reason)<=500);
create table public.ascenso_plans (
 user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('activities','ascenso_goals')),
 ref text not null,
 day date not null default ((now() at time zone 'America/Mexico_City')::date),
 plan jsonb not null,
 primary key(user_id,kind,ref,day)
);
alter table public.ascenso_plans enable row level security;
revoke all on public.ascenso_plans from public,anon,authenticated;
grant select,insert,update on public.ascenso_plans to authenticated;
create policy own_plans on public.ascenso_plans for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create function public.ascenso_capture_plan() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 insert into public.ascenso_plans(user_id,kind,ref,plan)
 values(new.user_id,tg_table_name,new.id::text,to_jsonb(new)-'starting_point')
 on conflict(user_id,kind,ref,day) do update set plan=excluded.plan;
 return new;
end $$;
revoke all on function public.ascenso_capture_plan() from public,anon;
create trigger ascenso_activity_plan after insert or update on public.activities
 for each row execute function public.ascenso_capture_plan();
create trigger ascenso_goal_plan after insert or update on public.ascenso_goals
 for each row execute function public.ascenso_capture_plan();
insert into public.ascenso_plans(user_id,kind,ref,plan)
 select a.user_id,'activities',a.id::text,to_jsonb(a) from public.activities a
 union all select g.user_id,'ascenso_goals',g.id::text,to_jsonb(g)-'starting_point' from public.ascenso_goals g;
notify pgrst,'reload schema';
commit;
