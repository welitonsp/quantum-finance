-- =============================================================================
-- Quantum Finance — histórico de pagamentos das dívidas
-- Cada abatimento (feito à mão, por extrato, fatura ou contracheque) vira uma
-- linha em debt_payments, e o saldo da dívida muda na mesma transação.
-- Assim dá para ver de onde veio cada abatimento e desfazer um engano.
--
-- Só adiciona: 1 tabela e 2 funções. Nada é apagado nem reescrito.
-- O navegador só lê a tabela; gravar é só pelas funções, que validam dono,
-- verificação em duas etapas e conta liberada.
-- transaction_id liga o abatimento ao lançamento importado: o mesmo
-- lançamento não abate duas vezes (índice único enquanto não for desfeito).
-- Reverter: drop function public.undo_debt_payment(uuid);
--           drop function public.register_debt_payment(uuid, bigint, boolean, date, text, uuid, text);
--           drop table public.debt_payments;
-- =============================================================================

create table if not exists public.debt_payments (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  debt_id             uuid not null references public.debts (id) on delete cascade,
  -- valor informado e quanto de fato saiu do saldo (nunca abaixo de zero)
  amount_cents        bigint not null check (amount_cents between 1 and 9007199254740991),
  applied_cents       bigint not null check (applied_cents >= 0),
  counts_installment  boolean not null default false,
  -- o que este pagamento mudou na dívida, para o desfazer voltar exatamente
  installment_applied boolean not null default false,
  closed_debt         boolean not null default false,
  paid_on             date not null,
  source              text not null check (source in ('manual', 'extrato', 'cartao', 'contracheque')),
  transaction_id      uuid references public.transactions (id) on delete set null,
  note                text not null default '' check (char_length(note) <= 200 and note !~ '[[:cntrl:]]'),
  created_at          timestamptz not null default now(),
  undone_at           timestamptz,
  constraint debt_payments_applied_le_amount check (applied_cents <= amount_cents)
);

create index if not exists debt_payments_debt_idx on public.debt_payments (user_id, debt_id, paid_on desc);
create unique index if not exists debt_payments_transaction_once
  on public.debt_payments (transaction_id) where transaction_id is not null and undone_at is null;

alter table public.debt_payments enable row level security;
revoke all on table public.debt_payments from public, anon, authenticated;
grant select on table public.debt_payments to authenticated;

drop policy if exists debt_payments_owner_select on public.debt_payments;
create policy debt_payments_owner_select on public.debt_payments for select to authenticated
  using (user_id = (select auth.uid()));

-- Uma nova política permissiva não dispensa o segundo fator nem a conta liberada.
drop policy if exists debt_payments_mfa on public.debt_payments;
create policy debt_payments_mfa on public.debt_payments
  as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
drop policy if exists debt_payments_allowlist on public.debt_payments;
create policy debt_payments_allowlist on public.debt_payments
  as restrictive for all to authenticated
  using ((select public.app_user_allowed())) with check ((select public.app_user_allowed()));

-- Abate um pagamento: trava a dívida, grava o histórico e atualiza o saldo.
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

-- Desfaz um abatimento: devolve ao saldo exatamente o que ele tirou.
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

  return jsonb_build_object(
    'remaining_cents', v_remaining,
    'paid_installments', v_paid,
    'active', v_active
  );
end;
$function$;

revoke all on function public.register_debt_payment(uuid, bigint, boolean, date, text, uuid, text) from public, anon;
grant execute on function public.register_debt_payment(uuid, bigint, boolean, date, text, uuid, text) to authenticated;
revoke all on function public.undo_debt_payment(uuid) from public, anon;
grant execute on function public.undo_debt_payment(uuid) to authenticated;

notify pgrst, 'reload schema';
