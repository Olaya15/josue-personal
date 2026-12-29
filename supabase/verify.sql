-- Ejecutar como propietario en el editor SQL de Supabase antes de migrar.
-- Solo consulta los catálogos. Devuelve una fila por tabla, sin datos de usuarios.
-- Revisar RLS, las condiciones de lectura y escritura basadas en auth.uid(),
-- los roles de las políticas y los permisos de anon y authenticated.
-- Un permiso SQL puede estar limitado por RLS. Este informe no prueba aislamiento.
-- Hace falta comprobarlo también por la API sin sesión y con dos cuentas de prueba.
-- Los upserts necesitan claves únicas no parciales en (user_id, activity_id, day)
-- para activity_logs y (user_id, day) para daily_logs.
begin transaction read only;
set local search_path = pg_catalog;

with expected(tabla, campos) as (
  values
    ('profiles', array['user_id','timezone']),
    ('schedule_templates', array['id','user_id','name']),
    ('activities', array['id','user_id','title','start_time','end_time','weekdays','active']),
    ('activity_logs', array['user_id','activity_id','day','status','title_snapshot','notes']),
    ('daily_logs', array['user_id','day','notes','updated_at'])
)
select
  e.tabla,
  c.oid is not null as existe,
  pg_get_userbyid(c.relowner) as propietario,
  c.relrowsecurity as rls,
  c.relforcerowsecurity as rls_incluso_propietario,
  array(
    select unnest(e.campos)
    except
    select a.attname::text from pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  ) as campos_faltantes,
  (
    select jsonb_object_agg(a.attname, format_type(a.atttypid, a.atttypmod)
      || case when a.attnotnull then ' NOT NULL' else '' end)
    from pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  ) as columnas,
  (
    select jsonb_object_agg(r.rolname, jsonb_build_object(
      'propietario_o_miembro', pg_has_role(r.oid, c.relowner, 'USAGE'),
      'omite_rls', r.rolsuper or r.rolbypassrls,
      'uso_esquema', has_schema_privilege(r.oid, c.relnamespace, 'USAGE'),
      'select', has_any_column_privilege(r.oid, c.oid, 'SELECT'),
      'insert', has_any_column_privilege(r.oid, c.oid, 'INSERT'),
      'update', has_any_column_privilege(r.oid, c.oid, 'UPDATE'),
      'delete', has_table_privilege(r.oid, c.oid, 'DELETE'),
      'truncate', has_table_privilege(r.oid, c.oid, 'TRUNCATE')
    ))
    from pg_roles r
    where r.rolname in ('anon','authenticated') and c.oid is not null
  ) as permisos_sql,
  (
    select jsonb_agg(jsonb_build_object(
      'nombre', p.policyname, 'roles', p.roles, 'operacion', p.cmd,
      'modo', p.permissive, 'using', p.qual, 'with_check', p.with_check
    ) order by p.policyname)
    from pg_policies p where p.schemaname = 'public' and p.tablename = e.tabla
  ) as politicas,
  (
    select jsonb_object_agg(k.conname, pg_get_constraintdef(k.oid))
    from pg_constraint k where k.conrelid = c.oid
  ) as restricciones,
  array(
    select pg_get_indexdef(i.indexrelid) from pg_index i
    where i.indrelid = c.oid and i.indisunique and i.indisvalid
      and i.indimmediate and i.indpred is null and i.indexprs is null
  ) as indices_unicos
from expected e
left join pg_class c on c.oid = to_regclass(format('public.%I', e.tabla))
  and c.relkind in ('r', 'p')
order by e.tabla;

commit;
