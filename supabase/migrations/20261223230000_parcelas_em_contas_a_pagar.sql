-- =============================================================================
-- Quantum Finance — Contas a pagar também mostra as parcelas de Dívidas (23/12/2026)
--
-- * bills_of: mesmo corpo da 20261223170000 mais as parcelas (kind 'divida').
--   A tela, o aviso na Hoje e o lembrete usam bills_of, então ganham as parcelas
--   juntos. O controle da dívida (saldo, juros, histórico) continua em Dívidas.
-- * Parcela vencida sem registro fica "a_conferir", nunca "atrasada": o app não
--   tem o carnê, só o dia do vencimento, e muita gente paga fora do app.
-- * Consignado do contracheque fica de fora: já vem descontado do salário.
-- * pay_debt_bill registra o pagamento uma vez: cria o lançamento (ou liga ao que
--   veio do extrato) e abate a dívida por register_debt_payment, na mesma
--   transação. undo_debt_bill desfaz os dois.
--
-- Só acrescenta: nenhuma linha existente muda. Aplicar antes do cliente.
-- Reverter: reaplicar bills_of da 20261223170000 e apagar as funções novas.
-- =============================================================================
begin;

-- Mês da parcela, quando o pagamento foi confirmado em Contas a pagar.
alter table public.debt_payments
  add column if not exists installment_month text
    check (installment_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  add column if not exists created_transaction boolean not null default false;

-- Igual a nextDueDateStr (useDebts.ts): dia que não existe no mês vira 28.
create or replace function public.debt_due(p_day integer, p_month date)
returns date language sql immutable set search_path = '' as $$
  select p_month + (case when p_day <= extract(day from p_month + interval '1 month - 1 day')::int then p_day else 28 end) - 1;
$$;
revoke all on function public.debt_due(integer, date) from public, anon, authenticated;

-- Igual a calcMonthlyPaymentCents (useDebts.ts): tabela Price, centavos inteiros.
create or replace function public.debt_installment_cents(p_remaining bigint, p_rate numeric, p_left integer)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_left <= 0 or p_remaining <= 0 then 0
              when p_rate = 0 then round(p_remaining::numeric / p_left)
              else round(p_remaining * p_rate / (1 - power(1 + p_rate, -p_left))) end::bigint;
$$;
revoke all on function public.debt_installment_cents(bigint, numeric, integer) from public, anon, authenticated;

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
                else public.debt_installment_cents(d.remaining_cents, d.interest_rate, d.installments - d.paid_installments) end as amount,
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
  select 'divida', id, ym, name, null, amount, due,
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

create or replace function public.pay_debt_bill(
  p_debt_id uuid, p_month text, p_value_cents bigint, p_paid_on date,
  p_account_id uuid default null, p_transaction_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_today  date := (now() at time zone 'America/Sao_Paulo')::date;
  v_debt   public.debts%rowtype;
  v_bill   record;
  v_tx     public.transactions%rowtype;
  v_left   integer;
  v_abate  bigint;
  v_result jsonb;
begin
  if v_uid is null then raise exception 'login necessário' using errcode = 'QF401'; end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if p_value_cents is null or p_value_cents <= 0
     or p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 400 then
    raise exception 'dados do pagamento inválidos' using errcode = '22023';
  end if;

  select * into v_debt from public.debts where id = p_debt_id and user_id = v_uid for update;
  if not found then raise exception 'dívida não encontrada' using errcode = 'P0002'; end if;
  -- só paga o que a tela mostra: a mesma regra decide se a parcela está em aberto
  select b.* into v_bill from public.bills_of(v_uid, v_today) b
   where b.kind = 'divida' and b.ref_id = p_debt_id and b.month = p_month;
  if not found then raise exception 'esta parcela não aceita confirmação neste mês' using errcode = '22023'; end if;
  if v_bill.status = 'paga' then
    -- toque repetido: devolve o mesmo pagamento
    if v_bill.can_undo and v_bill.amount_cents = p_value_cents and v_bill.transaction_id is not null
       and (p_transaction_id is null or p_transaction_id = v_bill.transaction_id) then
      return v_bill.transaction_id;
    end if;
    raise exception 'parcela já paga neste mês' using errcode = '23505';
  end if;

  if p_transaction_id is not null then
    select * into v_tx from public.transactions
     where id = p_transaction_id and user_id = v_uid and deleted_at is null for update;
    if not found then raise exception 'lançamento não encontrado' using errcode = 'P0002'; end if;
    if v_tx.type <> 'saida' or v_tx.value_cents <> p_value_cents or v_tx.paid_invoice_month is not null then
      raise exception 'lançamento incompatível com a conta' using errcode = '22023';
    end if;
    if exists (select 1 from public.recurring_execution_links where origin_transaction_id = v_tx.id) then
      raise exception 'lançamento já ligado a outra conta' using errcode = '23505';
    end if;
  else
    insert into public.transactions (user_id, description, value_cents, type, category, date, is_recurring, account_id)
    values (v_uid, v_debt.name, p_value_cents, 'saida', 'Outros', p_paid_on, true, p_account_id)
    returning * into v_tx;
  end if;

  -- O que sai do saldo é a parcela menos os juros do mês (como loanAmortizationCents).
  -- Na última, quem paga pelo menos o saldo quita; menos que isso é recusado pelo banco.
  v_left  := v_debt.installments - v_debt.paid_installments;
  v_abate := case when v_left = 1 then least(p_value_cents, v_debt.remaining_cents)
                  else p_value_cents - round(v_debt.remaining_cents * v_debt.interest_rate) end;
  if v_abate <= 0 then v_abate := round(v_debt.remaining_cents::numeric / v_left); end if;

  v_result := public.register_debt_payment(
    v_debt.id, greatest(1, least(v_abate, v_debt.remaining_cents)), true, p_paid_on,
    case when p_transaction_id is null then 'manual' else 'extrato' end, v_tx.id, 'Contas a pagar');
  update public.debt_payments
     set installment_month = p_month, created_transaction = p_transaction_id is null
   where id = (v_result ->> 'payment_id')::uuid and user_id = v_uid;
  return v_tx.id;
end;
$$;
revoke all on function public.pay_debt_bill(uuid, text, bigint, date, uuid, uuid) from public, anon;
grant execute on function public.pay_debt_bill(uuid, text, bigint, date, uuid, uuid) to authenticated;

create or replace function public.undo_debt_bill(p_debt_id uuid, p_month text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_pay public.debt_payments%rowtype;
begin
  if v_uid is null then raise exception 'login necessário' using errcode = 'QF401'; end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  select * into v_pay from public.debt_payments
   where user_id = v_uid and debt_id = p_debt_id and installment_month = p_month and undone_at is null
   order by created_at desc limit 1;
  if not found then raise exception 'pagamento não encontrado' using errcode = 'P0002'; end if;
  -- confere de novo com trava: toque repetido recebe already_undone e nada muda
  perform public.undo_debt_payment(v_pay.id);
  if v_pay.created_transaction then
    update public.transactions set deleted_at = now()
     where id = v_pay.transaction_id and user_id = v_uid and deleted_at is null;
  end if;
end;
$$;
revoke all on function public.undo_debt_bill(uuid, text) from public, anon;
grant execute on function public.undo_debt_bill(uuid, text) to authenticated;

commit;

notify pgrst, 'reload schema';
