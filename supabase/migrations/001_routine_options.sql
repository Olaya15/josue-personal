-- Opcional. Revisar primero supabase/verify.sql y las políticas de la base real.
-- Ejecutar el archivo completo como propietario. Un error cancela la transacción.
-- Las rutinas anteriores conservan sus valores. Los campos nuevos admiten NULL.
-- No modifica políticas, permisos ni registros y no demuestra aislamiento.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '5s';

-- Plantilla privada de esta sesión. Sirve para comparar tipos y restricciones
-- con el catálogo incluso al repetir la migración. Desaparece al confirmar.
create temporary table josue_routine_model (
  pillars text[],
  start_date date,
  end_date date,
  constraint josue_pillars_v1 check (
    pillars is null or (
      coalesce(array_ndims(pillars), 1) = 1
      and cardinality(pillars) <= 9
      and pillars <@ array['BODY','WEALTH','TECH','PRESENCE','LANGUAGES',
                           'MIND','DISCIPLINE','INNER SELF','ART']::text[]
    )
  ),
  constraint josue_dates_v1 check (end_date >= start_date)
) on commit drop;

lock table public.activities in access exclusive mode;
do $migration$
declare
  relation_name text;
  col record;
  rule record;
  existing_rule text;
begin
  foreach relation_name in array array['profiles','schedule_templates','activities','activity_logs','daily_logs']
  loop
    if not exists (
      select 1 from pg_class c join pg_attribute a on a.attrelid = c.oid
      where c.oid = to_regclass(format('public.%I', relation_name))
        and c.relkind = 'r' and c.relrowsecurity
        and a.attname = 'user_id' and a.atttypid = 'uuid'::regtype and not a.attisdropped
    ) then
      raise exception 'Revisar public.%, su columna user_id de tipo uuid y RLS antes de migrar.', relation_name;
    end if;
  end loop;

  if not exists (
    select 1 from pg_attribute
    where attrelid = 'public.activities'::regclass and not attisdropped
      and attname in ('id','title','start_time','end_time','weekdays','active')
    having count(*) = 6
  ) then
    raise exception 'Faltan columnas de la rutina base en public.activities.';
  end if;

  for col in
    select m.attname, m.atttypid as wanted, a.atttypid as actual, a.attnotnull,
           a.atthasdef, a.attgenerated, a.attidentity, a.attndims, m.attndims as dimensions
    from pg_attribute m left join pg_attribute a
      on a.attrelid = 'public.activities'::regclass and a.attname = m.attname and not a.attisdropped
    where m.attrelid = 'pg_temp.josue_routine_model'::regclass and m.attnum > 0
  loop
    if col.actual is null then
      execute format('alter table public.activities add column %I %s', col.attname, col.wanted::regtype);
    elsif col.actual <> col.wanted or col.attndims <> col.dimensions
       or col.attnotnull or col.atthasdef or col.attgenerated <> '' or col.attidentity <> '' then
      raise exception 'La columna public.activities.% existente es incompatible. No se sobrescribirá.', col.attname;
    end if;
  end loop;

  for rule in
    select conname, pg_get_constraintdef(oid) as definition from pg_constraint
    where conrelid = 'pg_temp.josue_routine_model'::regclass and contype = 'c'
  loop
    select pg_get_constraintdef(oid) into existing_rule from pg_constraint
    where conrelid = 'public.activities'::regclass and conname = rule.conname;
    if not found then
      execute format('alter table public.activities add constraint %I %s', rule.conname, rule.definition);
    elsif existing_rule <> rule.definition then
      raise exception 'La restricción % existente no coincide con la esperada.', rule.conname;
    end if;
  end loop;
end
$migration$;
commit;
