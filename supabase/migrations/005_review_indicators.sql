-- Indicadores opcionales de cada revisión. Conserva la política por cuenta.
begin;
do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.ascenso_reviews'::regclass)
    then raise exception 'Activa RLS antes de continuar'; end if;
end $$;
alter table public.ascenso_reviews add column if not exists indicators jsonb
  check (jsonb_typeof(indicators)='array' and jsonb_array_length(indicators)<=8 and length(indicators::text)<=4096);
notify pgrst, 'reload schema';
commit;
