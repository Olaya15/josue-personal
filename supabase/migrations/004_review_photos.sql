-- Ejecutar después de 003. La foto hereda la política de su revisión.
begin;
do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.ascenso_reviews'::regclass)
    then raise exception 'Activa RLS antes de continuar'; end if;
end $$;
alter table public.ascenso_reviews add column if not exists photo text
  check (length(photo)<=180000 and photo like 'data:image/jpeg;base64,%');
notify pgrst, 'reload schema';
commit;
