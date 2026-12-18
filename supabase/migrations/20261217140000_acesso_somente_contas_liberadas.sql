-- =============================================================================
-- Quantum Finance — acesso só para contas liberadas (auditoria 17/12/2026)
--
-- Regra do dono: o Quantum é usado só pela conta dele até ele liberar outras.
-- Antes desta migration, qualquer pessoa que criasse conta (e-mail ou Google)
-- e ativasse o TOTP usava o app com dados próprios e a cota de IA.
--
-- O que muda:
--   1. public.app_allowed_users guarda os ids (auth.users.id) liberados. Nenhum
--      e-mail fica no repositório (ele é público): a lista nasce com as contas
--      que já existem no momento da aplicação. Em produção, conferido em
--      17/12/2026: só a conta do dono.
--   2. public.app_user_allowed() responde se a sessão atual é de conta liberada.
--   3. api_pre_request recusa QUALQUER pedido da API (tabelas e /rpc) de conta
--      logada não liberada, antes da checagem de TOTP que já existia.
--   4. Política RESTRITIVA "<tabela>_allowlist" em toda tabela com RLS do
--      schema public (cobre também o Realtime, que não passa pelo pre_request).
--
-- Não apaga dados. Liberar outra pessoa depois:
--   insert into public.app_allowed_users (user_id) values ('<id da conta>');
-- Desfazer (rollback):
--   drop policy "<tabela>_allowlist" em cada tabela; restaurar api_pre_request
--   da migration 20261202000034; drop function app_user_allowed; drop table
--   app_allowed_users.
-- =============================================================================

create table public.app_allowed_users (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_allowed_users enable row level security;
revoke all on public.app_allowed_users from public, anon, authenticated;
-- mesmo padrão das demais tabelas (migration 20261128000029)
create policy app_allowed_users_mfa on public.app_allowed_users
  as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
comment on table public.app_allowed_users is
  'Contas liberadas para usar o Quantum. Sem políticas: ninguém da API lê ou grava; só o dono pelo painel/SQL.';

-- Semente: contas existentes agora. Falha fechado se houver contas e nenhuma
-- entrar (evita trancar o dono do lado de fora).
insert into public.app_allowed_users (user_id)
select u.id from auth.users u
on conflict do nothing;

do $$
begin
  if exists (select 1 from auth.users) and not exists (select 1 from public.app_allowed_users) then
    raise exception 'app_allowed_users ficou vazia com contas existentes; abortando';
  end if;
end $$;

create or replace function public.app_user_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.app_allowed_users a where a.user_id = auth.uid()
  );
$$;

revoke all on function public.app_user_allowed() from public, anon, authenticated;
grant execute on function public.app_user_allowed() to anon, authenticated;
comment on function public.app_user_allowed() is
  'Fail-closed: true só para sessão de conta presente em app_allowed_users.';

-- Pre-request: conta logada não liberada não usa nada da API.
create or replace function public.api_pre_request()
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_path text := coalesce(current_setting('request.path', true), '');
begin
  if auth.uid() is not null and not public.app_user_allowed() then
    raise exception 'acesso não liberado para esta conta' using errcode = '42501';
  end if;
  if v_path like '/rpc/%' and v_path <> '/rpc/mfa_ok' and not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.api_pre_request() from public;
grant execute on function public.api_pre_request() to anon, authenticated;

-- Política restritiva em toda tabela com RLS (inclui a nova, sem efeito nela).
do $$
declare
  t text;
begin
  for t in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  loop
    if not exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_allowlist'
    ) then
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated '
        'using ((select public.app_user_allowed())) with check ((select public.app_user_allowed()))',
        t || '_allowlist', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload config';
