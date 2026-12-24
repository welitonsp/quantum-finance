-- =============================================================================
-- Quantum Finance — desfazer a parcela pela tela Dívidas também tira o gasto
--
-- pay_debt_bill (Contas a pagar) cria o lançamento e abate a dívida. Só
-- undo_debt_bill tirava os dois; undo_debt_payment, usada em Dívidas, devolvia
-- o saldo e deixava o gasto. A regra passa para undo_debt_payment, que as duas
-- telas usam: sai apenas o lançamento que o próprio pagamento criou
-- (created_transaction). O que já existia, como um Pix do extrato, fica.
-- Em undo_debt_bill a mesma exclusão deixa de achar linha e nada mais muda.
--
-- Não altera nenhuma linha existente. Pode entrar antes ou depois do cliente.
-- Reverter: reaplicar undo_debt_payment da 20261218090000.
-- =============================================================================
create or replace function public.undo_debt_payment(p_payment_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid  uuid := auth.uid();
  v_pay  public.debt_payments%rowtype;
  v_debt public.debts%rowtype;
  v_remaining bigint;
  v_paid smallint;
  v_active boolean;
  v_removed boolean := false;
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

  select * into v_pay from public.debt_payments p
   where p.id = p_payment_id and p.user_id = v_uid
   for update;
  if not found then
    raise exception 'pagamento não encontrado' using errcode = 'P0002';
  end if;
  if v_pay.undone_at is not null then
    raise exception 'pagamento já desfeito' using errcode = '22023', detail = 'already_undone';
  end if;

  select * into v_debt from public.debts d
   where d.id = v_pay.debt_id and d.user_id = v_uid
   for update;
  if not found then
    raise exception 'dívida não encontrada' using errcode = 'P0002';
  end if;

  v_remaining := least(v_debt.total_cents, v_debt.remaining_cents + v_pay.applied_cents);
  v_paid      := greatest(0, v_debt.paid_installments - case when v_pay.installment_applied then 1 else 0 end);
  -- Recalcula pelo resultado: desfazer um pagamento antigo depois que outro
  -- quitou a dívida também a reabre, se voltou a ter saldo e parcelas.
  v_active    := not (v_remaining = 0 or v_paid >= v_debt.installments);

  update public.debts
     set remaining_cents = v_remaining, paid_installments = v_paid, active = v_active
   where id = v_debt.id and user_id = v_uid;

  update public.debt_payments set undone_at = now() where id = v_pay.id;

  if v_pay.created_transaction then
    update public.transactions set deleted_at = now()
     where id = v_pay.transaction_id and user_id = v_uid and deleted_at is null;
    v_removed := found;
  end if;

  return jsonb_build_object(
    'remaining_cents', v_remaining,
    'paid_installments', v_paid,
    'active', v_active,
    'transaction_removed', v_removed
  );
end;
$function$;

notify pgrst, 'reload schema';
