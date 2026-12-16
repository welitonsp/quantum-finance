-- DB01 · assinatura normalizada do esquema public (somente leitura; nenhum dado de usuário).
-- Mesma consulta no banco hospedado e num banco local montado pelas migrations; compare as saídas.
-- Normalização das definições (funções, restrições, políticas, gatilhos, índices, visões):
--   * comentários "--" removidos só FORA de textos entre aspas simples;
--   * a definição é quebrada em pedaços (texto entre aspas inteiro, ou sequência sem espaço)
--     e remontada com um espaço entre eles: espaços e quebras de linha deixam de importar,
--     mas o conteúdo entre aspas fica intacto ('a b' <> 'ab').
-- Permissão de execução: anon e authenticated pelo privilégio efetivo; PUBLIC lido
-- direto da ACL da função (ou da ACL padrão quando proacl é nulo).
-- Não cobre auth, storage, cron e publicações. Limite: texto com $$ dentro do corpo
-- não é tratado como literal (não há uso no repositório).
with raw as (
  select 'function' k, p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' n, pg_get_functiondef(p.oid) d
  from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public'
  union all
  select 'constraint', cl.relname||'.'||co.conname, pg_get_constraintdef(co.oid)
  from pg_constraint co join pg_class cl on cl.oid=co.conrelid join pg_namespace ns on ns.oid=cl.relnamespace where ns.nspname='public'
  union all
  select 'policy', tablename||'.'||policyname,
    permissive||'|'||array_to_string(roles,',')||'|'||cmd||'|'||coalesce(qual,'')||'|'||coalesce(with_check,'')
  from pg_policies where schemaname='public'
  union all
  select 'trigger', c.relname||'.'||t.tgname, pg_get_triggerdef(t.oid)
  from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='public' and not t.tgisinternal
  union all
  select 'index', indexname, indexdef from pg_indexes where schemaname='public'
  union all
  -- Visões: consulta e opções (ex.: security_invoker), não só colunas e permissões.
  select 'view', c.relname, pg_get_viewdef(c.oid)||'|'||coalesce(array_to_string(array(select unnest(c.reloptions) order by 1), ','), '')
  from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='public' and c.relkind in ('v','m')),
normalized as (
  select r.k, r.n, md5(coalesce((
    select string_agg(m[1], ' ' order by ord)
    from regexp_matches(
      regexp_replace(r.d, $re$('(?:[^']|'')*')|--[^\n]*$re$, '\1', 'g'),
      $re$('(?:[^']|'')*'|[^\s']+)$re$, 'g') with ordinality as t(m, ord)), '')) s
  from raw r),
col as (
  -- format_type inclui precisão e escala: numeric(9,6) <> numeric(9,2).
  select 'column', c.relname||'.'||a.attname,
    md5(format_type(a.atttypid, a.atttypmod)||'|'||case when a.attnotnull then 'NO' else 'YES' end||'|'||coalesce(pg_get_expr(d.adbin, d.adrelid),''))
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace ns on ns.oid=c.relnamespace
  left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
  where ns.nspname='public' and c.relkind in ('r','v','m','p','f') and a.attnum>0 and not a.attisdropped),
rls as (
  select 'rls', c.relname, (c.relrowsecurity::text||'|'||c.relforcerowsecurity::text)
  from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='public' and c.relkind='r'),
tgr as (
  select 'table_grant', table_name||'.'||grantee, string_agg(privilege_type, ',' order by privilege_type)
  from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','PUBLIC') group by 1,2),
fgr as (
  select 'function_grant', p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
    concat_ws(',',
      case when has_function_privilege('anon', p.oid, 'execute') then 'anon' end,
      case when has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated' end,
      case when exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                        where a.grantee = 0 and a.privilege_type = 'EXECUTE') then 'public' end)
  from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public')
select string_agg(k||'|'||n||'|'||s, E'\n' order by k, n) from (
  select * from normalized union all select * from col union all select * from rls
  union all select * from tgr union all select * from fgr) x;
