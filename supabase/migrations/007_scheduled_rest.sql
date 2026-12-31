-- Después de 006. Afecta a todas las cuentas del proyecto.
-- Las antiguas excepciones manuales pasan a faltas. No se borran filas.
begin;
set local lock_timeout='5s';
lock table public.activity_logs, public.ascenso_entries in share row exclusive mode;
do $$
begin
  if exists (select from public.activity_logs where status='skipped' and actual_minutes>0)
    then raise exception 'Hay excepciones con minutos registrados. Revisa esos datos antes de continuar.'; end if;
end $$;
update public.activity_logs set status='pending', missed=true where status='skipped';
update public.ascenso_entries set status='missed' where status='skipped';
alter table public.activity_logs add constraint ascenso_no_manual_rest check (status <> 'skipped');
alter table public.ascenso_entries add constraint ascenso_no_manual_rest check (status <> 'skipped');
notify pgrst,'reload schema';
commit;
