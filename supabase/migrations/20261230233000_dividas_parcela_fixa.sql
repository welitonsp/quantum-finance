-- =============================================================================
-- Quantum Finance — dívida com valor fixo combinado (30/12/2026)
--
-- Empréstimo entre pessoas costuma ser "R$ 250,00 por mês até acabar": o valor
-- é redondo e a última parcela é o que sobrar. O app só sabia dividir o saldo
-- pelas parcelas que faltam, e mostrava um valor que ninguém combinou.
--
-- * debts.fixed_payment_cents: valor combinado por mês, só em dívida sem juros.
--   Nulo = como sempre foi.
-- * O número de parcelas dessas dívidas sai do saldo: quem paga o dobro num mês
--   termina antes, e quem paga menos termina depois.
-- * bills_of: mesma regra de antes, com a parcela certa. pay_debt_bill não muda:
--   sem juros, o valor pago abate inteiro.
-- * register_debt_payment: mesmo corpo da 20261218223000; no valor combinado, a
--   última parcela aceita menos que o saldo, e o resto fica para o mês seguinte.
--
-- Só acrescenta: nenhuma linha existente muda. Aplicar antes do cliente.
-- Reverter: reaplicar bills_of da 20261224220000 e register_debt_payment da
-- 20261218223000, e apagar o gatilho; a coluna pode ficar.
-- =============================================================================
begin;

alter table public.debts
  add column if not exists fixed_payment_cents bigint;
alter table public.debts
  drop constraint if exists debts_fixed_payment_check,
  add constraint debts_fixed_payment_check check (
    fixed_payment_cents is null
    or (fixed_payment_cents between 1 and 9007199254740991 and interest_rate = 0 and amortization = 'price')),
  -- pagar menos que o combinado estica o prazo: o teto de 600 não pode recusar o pagamento
  drop constraint if exists debts_installments_check,
  add constraint debts_installments_check check (installments >= 1 and (installments <= 600 or fixed_payment_cents is not null));

-- Igual a debtInstallment (useDebts.ts), em centavos inteiros.
create or replace function public.debt_installment_cents(
  p_remaining bigint, p_rate numeric, p_left integer, p_amortization text, p_fee bigint, p_fixed bigint)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_left <= 0 or p_remaining <= 0 then 0
              when p_fixed is not null then least(p_fixed, p_remaining) + p_fee
              else public.debt_installment_cents(p_remaining, p_rate, p_left, p_amortization, p_fee) end::bigint;
$$;
revoke all on function public.debt_installment_cents(bigint, numeric, integer, text, bigint, bigint) from public, anon, authenticated;

-- Igual a fixedInstallmentsLeft (useDebts.ts). Quitada, o número fica como estava.
create or replace function public.debt_fixed_installments()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.fixed_payment_cents is not null and new.remaining_cents > 0 then
    new.installments := new.paid_installments + ceil(new.remaining_cents::numeric / new.fixed_payment_cents);
    -- desfazer um pagamento de dívida quitada devolve saldo: ela volta às ativas
    if tg_op = 'UPDATE' and old.remaining_cents = 0 then new.active := true; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.debt_fixed_installments() from public, anon, authenticated;
drop trigger if exists debts_fixed_installments on public.debts;
create trigger debts_fixed_installments before insert or update on public.debts
  for each row execute function public.debt_fixed_installments();

create or replace function public.bills_of(p_user uuid, p_today date)
returns table (
  kind text, ref_id uuid, month text, description text, category text,
  amount_cents bigint, due_date date, status text, paid_on date,
  transaction_id uuid, auto_post boolean, frequency text, account_id uuid,
  can_undo boolean, partial boolean
)
language sql stable set search_path = '' as $$
  with occurrence as (
    select r.*, to_char(m.month, 'YYYY-MM') as ym,
           public.recurring_period_due(r.due_day, r.business_day_rule, m.month::date, r.start_date, r.end_date) as due
      from public.recurring_tasks r
     cross join lateral generate_series(
       date_trunc('month', case when r.auto_post then p_today
                                else greatest(r.start_date, p_today - 365) end::timestamp),
       date_trunc('month', (p_today + 35)::timestamp), interval '1 month') as m(month)
     where r.user_id = p_user and r.type = 'saida' and r.card_id is null
       and (r.frequency = 'mensal' or r.due_month = extract(month from m.month))
  ), conta as (
    select o.*, l.origin as link_origin, l.value_cents as paid_cents, t.id as tx_id, t.date as tx_date
      from occurrence o
      left join public.recurring_execution_links l
        on l.user_id = o.user_id and l.origin_task_id = o.id and l.occurrence_month = o.ym
      left join public.transactions t
        on t.id = l.transaction_id and t.user_id = l.user_id and t.deleted_at is null
     where o.due is not null
  ), janela as (
    select c.*, to_char(date_trunc('month', p_today) + (s || ' month')::interval, 'YYYY-MM') as comp,
           public.card_invoice_competencia(p_today, c.closing_day) as aberta
      from public.credit_cards c cross join generate_series(-2, 0) as s
     where c.user_id = p_user and c.active
  ), fatura as (
    select j.id, j.name, j.comp, j.comp = j.aberta as is_open, v.charges, v.credits, v.payments, v.paid_on,
           (d.first_day + (least(j.due_day, extract(day from d.first_day + interval '1 month - 1 day')::int) - 1)) as due
      from janela j
     cross join lateral (
       select ((j.comp || '-01')::date
               + (case when j.due_day > j.closing_day then interval '1 month' else interval '2 months' end))::date as first_day
     ) d
     cross join lateral (
       select coalesce(sum(t.value_cents) filter (where t.type = 'saida' and t.paid_invoice_month is null), 0)::bigint as charges,
              coalesce(sum(t.value_cents) filter (where t.type = 'entrada' and t.paid_invoice_month is null
                                                    and public.card_credit_line(t.description)), 0)::bigint as credits,
              coalesce(sum(t.value_cents) filter (where t.paid_invoice_month is not null and t.date <= p_today), 0)::bigint as payments,
              max(t.date) filter (where t.paid_invoice_month is not null and t.date <= p_today) as paid_on
         from public.transactions t
        where t.user_id = p_user and t.card_id = j.id and t.deleted_at is null
          and coalesce(t.paid_invoice_month, public.card_invoice_competencia(t.date, j.closing_day)) = j.comp
     ) v
     where j.comp <= j.aberta
       and j.comp >= to_char((j.aberta || '-01')::date - interval '1 month', 'YYYY-MM')
  ), divida as (
    -- consignado vem descontado no contracheque (marca "(rubrica 000000)" no nome): não é conta a pagar
    select d.*, (d.created_at at time zone 'America/Sao_Paulo')::date as created_on
      from public.debts d
     where d.user_id = p_user and not (d.category = 'emprestimo' and d.name ~ '\(rubrica [0-9]{6}\)$')
  ), pagamento as (
    -- pagamento feito em Dívidas ou pelo extrato não diz o mês: vale o vencimento mais próximo
    select p.debt_id, coalesce(p.installment_month, perto.ym) as ym, max(p.paid_on) as paid_on,
           (array_agg(t.id order by p.created_at desc))[1] as tx_id,
           sum(coalesce(t.value_cents, p.amount_cents))::bigint as amount,
           bool_or(p.installment_month is not null) as from_bill
      from public.debt_payments p
      join divida d on d.id = p.debt_id
      left join public.transactions t on t.id = p.transaction_id and t.user_id = p.user_id and t.deleted_at is null
     cross join lateral (
       select to_char(m.month, 'YYYY-MM') as ym
         from generate_series(date_trunc('month', p.paid_on::timestamp) - interval '1 month',
                              date_trunc('month', p.paid_on::timestamp) + interval '1 month', interval '1 month') as m(month)
        order by abs(public.debt_due(d.due_day_of_month, m.month::date) - p.paid_on), m.month limit 1
     ) perto
     where p.user_id = p_user and p.undone_at is null and p.installment_applied
     group by 1, 2
  ), parcela as (
    select d.*, o.ym, o.due, g.paid_on, g.tx_id, g.from_bill,
           case when g.paid_on is not null then g.amount
                else public.debt_installment_cents(d.remaining_cents, d.interest_rate, d.installments - d.paid_installments, d.amortization, d.monthly_fee_cents, d.fixed_payment_cents) end as amount,
           count(*) filter (where g.paid_on is null and o.due >= greatest(d.start_date, d.created_on, p_today - 35))
             over (partition by d.id order by o.due) as open_position
      from divida d
     cross join lateral (
       select to_char(m.month, 'YYYY-MM') as ym, public.debt_due(d.due_day_of_month, m.month::date) as due
         from generate_series(date_trunc('month', p_today::timestamp) - interval '12 months',
                              date_trunc('month', (p_today + 35)::timestamp), interval '1 month') as m(month)
     ) o
      left join pagamento g on g.debt_id = d.id and g.ym = o.ym
  )
  select 'conta', id, ym, description, category,
         case when tx_id is not null then paid_cents else value_cents end, due,
         case when tx_id is not null then 'paga'
              when not auto_post and due < p_today then 'atrasada'
              else 'a_vencer' end,
         tx_date, tx_id, auto_post,
         case when start_date = end_date then 'unica' else frequency end,
         account_id, tx_id is not null and link_origin in ('bill_payment', 'bill_link'), false
    from conta
   where case
     when tx_id is not null then greatest(due, tx_date) >= date_trunc('month', p_today)::date
     -- lançada pelo agendador e apagada pelo dono: não volta a aparecer
     when auto_post then active and due <= p_today + 35 and (last_executed_month is null or last_executed_month < ym)
     else active and due <= p_today + 35 end
  union all
  select 'cartao', id, comp, name, null,
         case when charges - credits - payments > 0 then charges - credits - payments else payments end, due,
         case when charges - credits - payments <= 0 then 'paga'
              when due < p_today then 'a_conferir'
              else 'a_vencer' end,
         case when charges - credits - payments <= 0 then paid_on end,
         null, null, 'mensal', null, false, is_open
    from fatura
   where (charges - credits - payments > 0 and due <= p_today + 35)
      or (payments > 0 and charges - credits - payments <= 0 and greatest(due, paid_on) >= date_trunc('month', p_today)::date)
  union all
  -- valor combinado: a parcela seguinte já desconta as que estão em aberto antes dela
  select 'divida', id, ym, name, null,
         case when paid_on is null and fixed_payment_cents is not null
              then public.debt_installment_cents(remaining_cents - (open_position - 1) * fixed_payment_cents, interest_rate,
                                                 installments - paid_installments, amortization, monthly_fee_cents, fixed_payment_cents)
              else amount end, due,
         case when paid_on is not null then 'paga'
              when due < p_today then 'a_conferir'
              else 'a_vencer' end,
         paid_on, tx_id, false, 'mensal', null, coalesce(from_bill, false), false
    from parcela
   where case when paid_on is not null then greatest(due, paid_on) >= date_trunc('month', p_today)::date
              else active and remaining_cents > 0 and due between greatest(start_date, created_on, p_today - 35) and p_today + 35
                   and open_position <= installments - paid_installments end;
$$;
revoke all on function public.bills_of(uuid, date) from public, anon, authenticated;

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
  -- No valor combinado, pagar menos só deixa o resto para o mês seguinte.
  if v_inst and v_paid >= v_debt.installments and v_remaining > 0 and v_debt.fixed_payment_cents is null then
    raise exception 'a última parcela precisa quitar o saldo' using errcode = '22023', detail = 'final_installment_short';
  end if;
  v_active    := not (v_remaining = 0 or (v_paid >= v_debt.installments and v_debt.fixed_payment_cents is null));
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

commit;

notify pgrst, 'reload schema';
