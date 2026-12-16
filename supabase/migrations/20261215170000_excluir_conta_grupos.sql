-- =============================================================================
-- Quantum Finance — exclusão de conta preserva o dinheiro dos outros membros
-- Decisão D1 (GR01, 15/12/2026), etapa 1. Ensaio: docs/audit/GR01-ENSAIO-2026-12-15.md.
-- 1. Valor em aberto em grupo (o titular deve a alguém, ou alguém deve ao titular
--    numa despesa que ele pagou) bloqueia a exclusão: QF409, detail
--    'group_obligations_open'. Nada é apagado.
-- 2. Grupo do titular com outros membros passa ao membro mais antigo
--    (joined_at, depois user_id) em vez de ser apagado em cascata.
-- Fora desta etapa: preservar histórico já quitado de despesas pagas pelo titular
-- e de cotas dele (exige mudar FKs/PK das tabelas de grupo).
-- Só CREATE OR REPLACE da função: sem DROP, sem mudança de dados. Reaplicável.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delete_my_account()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  -- D1 (GR01): não apagar dinheiro de outras pessoas. Valor em aberto em grupo
  -- compartilhado (a pagar ou a receber) bloqueia a exclusão até ser quitado.
  if exists (
    select 1 from public.group_expense_shares s
      join public.group_expenses e on e.id = s.expense_id
     where s.user_id = v_uid and not s.paid and s.amount_cents > 0 and e.payer_id <> v_uid
  ) or exists (
    select 1 from public.group_expenses e
      join public.group_expense_shares s on s.expense_id = e.id
     where e.payer_id = v_uid and s.user_id <> v_uid and not s.paid and s.amount_cents > 0
  ) then
    raise exception 'há valores em aberto em grupos compartilhados' using errcode = 'QF409', detail = 'group_obligations_open';
  end if;

  -- Grupo com outros membros passa para o membro mais antigo em vez de sumir para todos.
  update public.groups g
     set owner_id = (select m.user_id from public.group_members m
                      where m.group_id = g.id and m.user_id <> v_uid
                      order by m.joined_at, m.user_id limit 1)
   where g.owner_id = v_uid
     and exists (select 1 from public.group_members m where m.group_id = g.id and m.user_id <> v_uid);

  delete from auth.users where id = v_uid;
end;
$function$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
