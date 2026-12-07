-- =============================================================================
-- Quantum Finance — MFA obrigatório também para contas ainda não inscritas
--
-- A política original permitia AAL1 enquanto o usuário ainda não possuía fator
-- verificado. Isso era necessário durante a adoção gradual, mas deixava um
-- cliente customizado contornar o gate de inscrição da interface. A aplicação
-- já possui enrollment TOTP obrigatório e usa as APIs de Auth (fora do schema
-- public), portanto toda leitura, escrita e RPC financeira pode exigir AAL2.
--
-- Não remove dados nem fatores. O rollback operacional é restaurar a definição
-- anterior de mfa_ok; esta migration NÃO deve ser aplicada automaticamente em
-- produção sem a janela de implantação prevista no runbook.
-- =============================================================================

create or replace function public.mfa_ok()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;

comment on function public.mfa_ok() is
  'Fail-closed: somente sessão AAL2 pode acessar dados e RPCs protegidos do Quantum Finance.';
