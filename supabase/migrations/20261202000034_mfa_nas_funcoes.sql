-- =============================================================================
-- Quantum Finance — verificação em duas etapas também nas funções do banco
--
-- A 0029 pôs uma política RESTRITIVA (mfa_ok) em toda tabela. Mas as funções
-- "security definer" rodam como dono e ignoram RLS: com só a senha (sessão
-- aal1) dava para chamar create_transfer, execute_agent_action,
-- delete_my_account, convites de grupo etc. sem o código TOTP.
--
-- Correção em duas camadas:
-- 1) Checagem antes de TODA chamada /rpc/ da API (db_pre_request do
--    PostgREST). Vale para as funções de hoje e para as que vierem depois.
--    Tabelas continuam protegidas pelas políticas da 0029; mfa_ok fica de
--    fora para o app poder perguntar o estado antes do código.
-- 2) delete_my_account confere mfa_ok por conta própria (irreversível).
--
-- Sem DROP; sem mudança de dados.
-- =============================================================================

create or replace function public.api_pre_request()
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_path text := coalesce(current_setting('request.path', true), '');
begin
  if v_path like '/rpc/%' and v_path <> '/rpc/mfa_ok' and not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.api_pre_request() from public;
grant execute on function public.api_pre_request() to anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request = ''public.api_pre_request''';
  end if;
end $$;

notify pgrst, 'reload config';

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_last_auth bigint;
begin
  if v_uid is null then
    raise exception 'não autenticado' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;

  select max((m ->> 'timestamp')::bigint)
    into v_last_auth
    from jsonb_array_elements(
           case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
         ) as m
   where (m ->> 'timestamp') ~ '^\d{1,12}$';

  if v_last_auth is null or v_last_auth < extract(epoch from now())::bigint - 300 then
    raise exception 'login recente exigido para excluir a conta' using errcode = 'QF401';
  end if;

  delete from auth.users where id = v_uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
