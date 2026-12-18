-- =============================================================================
-- Quantum Finance — dívidas: a última parcela só conta se quitar o saldo
-- register_debt_payment marcava a dívida como quitada quando a última parcela
-- era contada, mesmo com saldo restante (ex.: dois pagamentos simultâneos em
-- abas diferentes). Agora recusa com detail 'final_installment_short'.
--
-- Só troca o corpo de uma função criada em 20261218090000; nada é apagado.
-- Assinatura, dono e permissões continuam os mesmos.
-- Reverter: reaplicar a função de 20261218090000_historico_pagamentos_dividas.sql
-- =============================================================================

create or replace function public.register_debt_payment(
  p_debt_id uuid,
  p_amount_cents bigint,
  p_counts_installment boolean,
  p_paid_on date,
  p_source text,
  p_transaction_id uuid default null,
  p_note text default ''
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid       uuid := auth.uid();
  v_debt      public.debts%rowtype;
  v_note      text := coalesce(pg_catalog.btrim(p_note), '');
  v_applied   bigint;
  v_inst      boolean;
  v_remaining bigint;
  v_paid      smallint;
  v_active    boolean;
  v_closed    boolean;
  v_id        uuid;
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
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 9007199254740991 then
    raise exception 'valor deve ser positivo e em centavos inteiros' using errcode = '22023';
  end if;
  if p_paid_on is null or p_paid_on < date '2000-01-01' or p_paid_on > current_date + 366 then
    raise exception 'data do pagamento inválida' using errcode = '22023';
  end if;
  if p_source is null or p_source not in ('manual', 'extrato', 'cartao', 'contracheque') then
    raise exception 'origem do pagamento inválida' using errcode = '22023';
  end if;
  if char_length(v_note) > 200 or v_note ~ '[[:cntrl:]]' then
    raise exception 'observação inválida' using errcode = '22023';
  end if;
  if p_transaction_id is not null and not exists (
    select 1 from public.transactions t where t.id = p_transaction_id and t.user_id = v_uid
  ) then
    raise exception 'lançamento não encontrado' using errcode = 'P0002';
  end if;

  select * into v_debt from public.debts d
   where d.id = p_debt_id and d.user_id = v_uid
   for update;
  if not found then
    raise exception 'dívida não encontrada' using errcode = 'P0002';
  end if;
  if not v_debt.active or v_debt.remaining_cents = 0 then
    raise exception 'dívida já quitada' using errcode = '22023', detail = 'debt_closed';
  end if;

  v_applied   := least(p_amount_cents, v_debt.remaining_cents);
  v_inst      := coalesce(p_counts_installment, false) and v_debt.paid_installments < v_debt.installments;
  v_remaining := v_debt.remaining_cents - v_applied;
  v_paid      := v_debt.paid_installments + case when v_inst then 1 else 0 end;
  -- A última parcela só conta se quitar o saldo. Vale também para dois
  -- pagamentos simultâneos (a linha da dívida está travada acima).
  if v_inst and v_paid >= v_debt.installments and v_remaining > 0 then
    raise exception 'a última parcela precisa quitar o saldo' using errcode = '22023', detail = 'final_installment_short';
  end if;
  v_active    := not (v_remaining = 0 or v_paid >= v_debt.installments);
  v_closed    := not v_active;

  insert into public.debt_payments
    (user_id, debt_id, amount_cents, applied_cents, counts_installment, installment_applied,
     closed_debt, paid_on, source, transaction_id, note)
  values
    (v_uid, v_debt.id, p_amount_cents, v_applied, coalesce(p_counts_installment, false), v_inst,
     v_closed, p_paid_on, p_source, p_transaction_id, v_note)
  returning id into v_id;

  update public.debts
     set remaining_cents = v_remaining, paid_installments = v_paid, active = v_active
   where id = v_debt.id and user_id = v_uid;

  return jsonb_build_object(
    'payment_id', v_id,
    'applied_cents', v_applied,
    'remaining_cents', v_remaining,
    'paid_installments', v_paid,
    'active', v_active
  );
end;
$function$;

revoke all on function public.register_debt_payment(uuid, bigint, boolean, date, text, uuid, text) from public, anon;
grant execute on function public.register_debt_payment(uuid, bigint, boolean, date, text, uuid, text) to authenticated;

notify pgrst, 'reload schema';
