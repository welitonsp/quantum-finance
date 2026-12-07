-- Testes do TOTP nas funções: com fator verificado, sessão aal1 não chama
-- nenhuma /rpc/ (exceto mfa_ok) nem exclui a conta; somente aal2 passa,
-- inclusive para contas que ainda não concluíram o enrollment.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_mfa_funcoes.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-0000000000e2');
insert into auth.mfa_factors (user_id, status) values
  ('00000000-0000-0000-0000-0000000000e1', 'verified');

set local role authenticated;

do $$
declare
  v_claims text := json_build_object(
    'aal', 'aal1',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint))
  )::text;
begin
  -- e1 com TOTP, só senha (aal1)
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
  perform set_config('request.jwt.claims', v_claims, true);

  foreach v_claims in array array['/rpc/create_transfer', '/rpc/delete_my_account',
                                  '/rpc/execute_agent_action', '/rpc/create_group_invite',
                                  '/rpc/consume_ai_call'] loop
    perform set_config('request.path', v_claims, true);
    begin
      perform public.api_pre_request();
      raise exception 'FALHA: aal1 com TOTP passou em %', v_claims;
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- mfa_ok e tabelas não são barrados aqui (tabelas têm as políticas da 0029)
  perform set_config('request.path', '/rpc/mfa_ok', true);
  perform public.api_pre_request();
  perform set_config('request.path', '/accounts', true);
  perform public.api_pre_request();

  -- exclusão direta da conta também barrada em aal1, mesmo com login recente
  begin
    perform public.delete_my_account();
    raise exception 'FALHA: aal1 com TOTP excluiu a conta';
  exception when insufficient_privilege then null;
  end;

  -- com o código (aal2) passa
  perform set_config('request.jwt.claims', '{"aal":"aal2"}', true);
  perform set_config('request.path', '/rpc/create_transfer', true);
  perform public.api_pre_request();

  -- e2 sem fator: aal1 também falha fechado (não pode contornar a UI)
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', true);
  perform set_config('request.jwt.claims', '{"aal":"aal1"}', true);
  begin
    perform public.api_pre_request();
    raise exception 'FALHA: aal1 sem fator passou na RPC';
  exception when insufficient_privilege then null;
  end;

  -- após o challenge TOTP, aal2 passa normalmente
  perform set_config('request.jwt.claims', '{"aal":"aal2"}', true);
  perform public.api_pre_request();
end $$;

reset role;
do $$ begin
  if not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000e1') then
    raise exception 'FALHA: conta com TOTP foi excluída em aal1';
  end if;
end $$;

rollback;
