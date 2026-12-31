-- Ejecutar una vez después de 007. No modifica registros anteriores.
begin;
set local lock_timeout='5s';
alter table public.activity_logs add column timer_started timestamptz,
 add column real_start time, add column real_end time,
 add check ((real_start is null) = (real_end is null)),
 add check (real_start is null or (status='completed' and actual_minutes>0)),
 add check (timer_started is null or (status='pending' and not missed));
alter table public.ascenso_entries add column timer_started timestamptz,
 add column real_start time, add column real_end time,
 add check ((real_start is null) = (real_end is null)),
 add check (real_start is null or status='completed'),
 add check (timer_started is null or status='pending');

create table public.ascenso_hours (
 user_id uuid not null references auth.users(id) on delete cascade,
 id bigint generated always as identity primary key,
 ref text not null, day date not null, until_day date,
 starts time not null, ends time not null,
 check (ends>starts and ends<time '24:00'),
 check (until_day is null or until_day>=day)
);
create index ascenso_hours_owner on public.ascenso_hours(user_id,id);
alter table public.ascenso_hours enable row level security;
revoke all on public.ascenso_hours from public,anon,authenticated;
grant select,insert on public.ascenso_hours to authenticated;
create policy own_hours on public.ascenso_hours for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

-- Un cambio permanente actualiza la rutina y su historial en la misma transacción.
create function public.ascenso_apply_hours() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if new.until_day is null then
  if new.day<>(now() at time zone 'America/Mexico_City')::date then
   raise exception 'Actualiza la fecha de hoy';
  end if;
  if new.ref like 'goal/%' then
   update public.ascenso_goals set start_time=new.starts,
    minutes=extract(epoch from new.ends-new.starts)::integer/60
    where user_id=new.user_id and 'goal/'||id::text=new.ref;
  else
   update public.activities set start_time=new.starts,end_time=new.ends
    where user_id=new.user_id and id::text=new.ref;
  end if;
  if not found then raise exception 'Actividad no disponible'; end if;
 end if;
 return new;
end $$;
revoke all on function public.ascenso_apply_hours() from public,anon;
create trigger apply_hours after insert on public.ascenso_hours
 for each row execute function public.ascenso_apply_hours();
notify pgrst,'reload schema';
commit;
