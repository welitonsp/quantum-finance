-- Objeto novo nasce fechado, e as tabelas atuais só têm o necessário.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_permissoes_minimas.sql
\set QUIET on
begin;

create table public.zz_sonda (id bigint generated always as identity primary key);
create sequence public.zz_sonda_seq;
create function public.zz_sonda_fn() returns int language sql as 'select 1';

do $$
declare
  r text;
  o record;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'public.zz_sonda', 'select, insert, update, delete, truncate, references, trigger')
      or has_sequence_privilege(r, 'public.zz_sonda_seq', 'usage, select, update')
      or has_function_privilege(r, 'public.zz_sonda_fn()', 'execute') then
      raise exception 'FALHA: objeto novo nasceu aberto para %', r;
    end if;
  end loop;

  for o in select c.oid, c.relname, c.relkind from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') loop
    if has_table_privilege('anon', o.oid, 'select, insert, update, delete, truncate, references, trigger') then
      raise exception 'FALHA: visitante com acesso a %', o.relname;
    end if;
    if has_table_privilege('authenticated', o.oid, 'truncate, references, trigger') then
      raise exception 'FALHA: permissão além do necessário em %', o.relname;
    end if;
  end loop;

  -- Funções abertas ao visitante: só as duas que decidem se o pedido entra.
  for o in select p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and has_function_privilege('anon', p.oid, 'execute')
              and p.proname not in ('api_pre_request', 'app_user_allowed') loop
    raise exception 'FALHA: visitante pode executar %', o.proname;
  end loop;
end $$;

-- Prazo do código do autenticador.
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f1');
set local role authenticated;
do $$
declare
  v_days int;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
  perform set_config('request.path', '/accounts', true);
  foreach v_days in array array[0, 30, 32] loop
    perform set_config('request.jwt.claims', json_build_object('aal', 'aal2', 'amr', json_build_array(
      json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint),
      json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint - v_days * 86400)
    ))::text, true);
    begin
      perform public.api_pre_request();
      if v_days = 32 then raise exception 'FALHA: código de 32 dias aceito'; end if;
    exception when insufficient_privilege then
      if v_days <> 32 then raise exception 'FALHA: código de % dias recusado', v_days; end if;
    end;
  end loop;
end $$;

rollback;
