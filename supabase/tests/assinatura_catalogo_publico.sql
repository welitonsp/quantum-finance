-- DB01 · assinatura normalizada do esquema public (somente leitura; nenhum dado de usuário).
-- Mesma consulta no banco hospedado e num banco local montado pelas migrations; compare as saídas.
-- Normaliza espaços, CRLF e comentários "--" das funções; não cobre auth, storage, cron e publicações.
with fn as (
  select 'function' k, p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' n,
    md5(regexp_replace(regexp_replace(pg_get_functiondef(p.oid), '--[^\n]*', '', 'g'), '\s+', '', 'g')) s
  from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public'),
col as (
  select 'column', c.table_name||'.'||c.column_name, md5(c.data_type||'|'||c.is_nullable||'|'||coalesce(c.column_default,''))
  from information_schema.columns c where c.table_schema='public'),
con as (
  select 'constraint', cl.relname||'.'||co.conname, md5(regexp_replace(pg_get_constraintdef(co.oid),'\s+','','g'))
  from pg_constraint co join pg_class cl on cl.oid=co.conrelid join pg_namespace ns on ns.oid=cl.relnamespace where ns.nspname='public'),
pol as (
  select 'policy', tablename||'.'||policyname, md5(permissive||'|'||array_to_string(roles,',')||'|'||cmd||'|'||regexp_replace(coalesce(qual,''),'\s+','','g')||'|'||regexp_replace(coalesce(with_check,''),'\s+','','g'))
  from pg_policies where schemaname='public'),
trg as (
  select 'trigger', c.relname||'.'||t.tgname, md5(regexp_replace(pg_get_triggerdef(t.oid),'\s+','','g'))
  from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='public' and not t.tgisinternal),
rls as (
  select 'rls', c.relname, (c.relrowsecurity::text||'|'||c.relforcerowsecurity::text)
  from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='public' and c.relkind='r'),
tgr as (
  select 'table_grant', table_name||'.'||grantee, string_agg(privilege_type, ',' order by privilege_type)
  from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated') group by 1,2),
fgr as (
  select 'function_grant', p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
    coalesce((select string_agg(r, ',' order by r) from unnest(array['anon','authenticated','public']) r
      where has_function_privilege(case when r='public' then 'anon' else r end, p.oid, 'execute')),'')
  from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public'),
idx as (
  select 'index', indexname, md5(regexp_replace(indexdef,'\s+','','g')) from pg_indexes where schemaname='public')
select string_agg(k||'|'||n||'|'||s, E'\n' order by k, n) from (
  select * from fn union all select * from col union all select * from con union all select * from pol
  union all select * from trg union all select * from rls union all select * from tgr union all select * from fgr union all select * from idx) x;
