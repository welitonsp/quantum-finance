-- Testes da trava de conta única (migration 20261217140000): conta logada que
-- não está em app_allowed_users não usa tabela, /rpc nem Realtime (políticas),
-- mesmo com TOTP (aal2). A conta liberada segue normal.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_acesso_liberado.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000f1'),   -- liberada
  ('00000000-0000-0000-0000-0000000000f2');   -- estranha
-- o stub libera toda conta nova; a estranha sai da lista aqui
delete from public.app_allowed_users where user_id = '00000000-0000-0000-0000-0000000000f2';

-- uma linha da estranha gravada por fora (como se fosse antiga)
insert into public.accounts (id, user_id, name, type)
values ('10000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f2', 'Conta F2', 'corrente');

create function pg_temp.login(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, true);
$$;
grant execute on function pg_temp.login(text) to anon, authenticated;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';

-- 1) estranha com aal2: pre_request recusa tabela e /rpc ----------------------
select pg_temp.login('00000000-0000-0000-0000-0000000000f2') \g /dev/null
do $$
declare p text;
begin
  foreach p in array array['/accounts', '/transactions', '/rpc/consume_ai_call', '/rpc/mfa_ok', '/rpc/create_transfer'] loop
    perform set_config('request.path', p, true);
    begin
      perform public.api_pre_request();
      raise exception 'FALHA: conta não liberada passou no pre_request em %', p;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

-- 2) estranha não lê nem grava nem as próprias linhas (políticas restritivas) --
do $$
begin
  if public.app_user_allowed() then
    raise exception 'FALHA: app_user_allowed() verdadeiro para conta não liberada';
  end if;
  if exists (select 1 from public.accounts) then
    raise exception 'FALHA: conta não liberada leu accounts';
  end if;
  begin
    insert into public.accounts (name, type) values ('Nova', 'corrente');
    raise exception 'FALHA: conta não liberada gravou em accounts';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 3) a lista não é legível nem gravável pela API ------------------------------
do $$
begin
  begin
    perform 1 from public.app_allowed_users;
    raise exception 'FALHA: authenticated leu app_allowed_users';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.app_allowed_users (user_id) values ('00000000-0000-0000-0000-0000000000f2');
    raise exception 'FALHA: conta se auto-liberou';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 4) conta liberada segue normal ---------------------------------------------
select pg_temp.login('00000000-0000-0000-0000-0000000000f1') \g /dev/null
do $$
begin
  perform set_config('request.path', '/accounts', true);
  perform public.api_pre_request();
  perform set_config('request.path', '/rpc/create_transfer', true);
  perform public.api_pre_request();
  insert into public.accounts (name, type) values ('Conta F1', 'corrente');
  if (select count(*) from public.accounts) <> 1 then
    raise exception 'FALHA: conta liberada não vê só a própria conta';
  end if;
end $$;

-- 5) sem login (anon) o pre_request não muda nada ----------------------------
reset role;
set local role anon;
select pg_temp.login('') \g /dev/null
select set_config('request.path', '/accounts', true) \g /dev/null
select public.api_pre_request() \g /dev/null

-- 6) toda tabela com RLS tem a política restritiva -----------------------------
reset role;
do $$
declare faltando text;
begin
  select string_agg(c.relname, ', ') into faltando
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
     and not exists (select 1 from pg_policies p
                      where p.schemaname = 'public' and p.tablename = c.relname
                        and p.policyname = c.relname || '_allowlist' and p.permissive = 'RESTRICTIVE');
  if faltando is not null then
    raise exception 'FALHA: tabelas sem política _allowlist: %', faltando;
  end if;
end $$;

-- 7) excluir a conta tira da lista (sem sobras) -------------------------------
delete from public.accounts where user_id = '00000000-0000-0000-0000-0000000000f1';
delete from auth.users where id = '00000000-0000-0000-0000-0000000000f1';
do $$
begin
  if exists (select 1 from public.app_allowed_users where user_id = '00000000-0000-0000-0000-0000000000f1') then
    raise exception 'FALHA: conta excluída continuou liberada';
  end if;
end $$;

rollback;
\echo 'rls_acesso_liberado: OK'
