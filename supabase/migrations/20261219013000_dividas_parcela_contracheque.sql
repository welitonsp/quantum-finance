-- =============================================================================
-- Quantum Finance — dívidas: parcela do contracheque entra uma vez só
-- Duas abas confirmando o mesmo contracheque chamavam register_debt_payment
-- duas vezes para a mesma parcela: o saldo caía em dobro e a contagem passava
-- do contracheque. Esta função nova recebe quantas parcelas a dívida tinha
-- quando a pessoa tocou. Com a linha da dívida travada, se a contagem já mudou,
-- recusa com detail 'installment_already_registered' sem gravar nada.
--
-- Só cria uma função; register_debt_payment e as tabelas ficam como estão.
-- Reverter: drop function public.register_payroll_installment(uuid, bigint, integer, date, text);
-- =============================================================================

create or replace function public.register_payroll_installment(
  p_debt_id uuid,
  p_amount_cents bigint,
  p_expected_paid_installments integer,
  p_paid_on date,
  p_note text default ''
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid  uuid := auth.uid();
  v_paid smallint;
begin
  if v_uid is null then
    raise exception 'login obrigatório' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if not public.app_user_allowed() then
    raise exception 'acesso não liberado' using errcode = '42501';
  end if;
  if p_expected_paid_installments is null or p_expected_paid_installments < 0 then
    raise exception 'parcelas pagas inválidas' using errcode = '22023';
  end if;

  select d.paid_installments into v_paid from public.debts d
   where d.id = p_debt_id and d.user_id = v_uid
   for update;
  if not found then
    raise exception 'dívida não encontrada' using errcode = 'P0002';
  end if;
  if v_paid <> p_expected_paid_installments then
    raise exception 'parcela já registrada' using errcode = '22023', detail = 'installment_already_registered';
  end if;

  -- Mesma transação e mesma linha travada: as validações e o abatimento são os de sempre.
  return public.register_debt_payment(p_debt_id, p_amount_cents, true, p_paid_on, 'contracheque', null, p_note);
end;
$function$;

revoke all on function public.register_payroll_installment(uuid, bigint, integer, date, text) from public, anon;
grant execute on function public.register_payroll_installment(uuid, bigint, integer, date, text) to authenticated;

notify pgrst, 'reload schema';
