-- =============================================================================
-- Quantum Finance — regra "fatura sem detalhe"
-- Pedido do dono (19/12/2026): separar conta e cartão. Ligar o pagamento da
-- fatura ao cartão tira esse pagamento do gasto (a compra do cartão já contou).
-- Quem só tem o extrato da conta, sem as compras do cartão, perderia o gasto do
-- mês inteiro. Regra: enquanto a fatura que o pagamento quitou não tiver
-- nenhuma compra lançada, o pagamento continua contando como gasto. Quando as
-- compras entram, ele vira só a quitação da fatura, sem mudar nada aqui.
--
-- Mesma regra do app (src/lib/invoiceDetail.ts):
--   * compra = saída com card_id, sem paid_invoice_month, não apagada;
--   * a compra pertence à fatura de invoiceCompetenciaForDate(data, fechamento):
--     competência = mês de INÍCIO da janela; fechamento em 29–31 num mês curto
--     cai no último dia do mês;
--   * cartão desconhecido: o pagamento segue fora do gasto (como antes).
--
-- Só muda dashboard_totals e as duas views de totais (mesmas colunas). Não
-- mexe em dados, no saldo das contas (cash_position) nem na fatura do cartão.
-- =============================================================================

create or replace function public.card_invoice_competencia(p_date date, p_closing_day integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_closing_day between 1 and 31
     and extract(day from p_date)::int < least(p_closing_day,
           extract(day from (date_trunc('month', p_date) + interval '1 month - 1 day'))::int)
      then to_char(p_date - interval '1 month', 'YYYY-MM')
    else to_char(p_date, 'YYYY-MM')
  end;
$$;

revoke all on function public.card_invoice_competencia(date, integer) from public, anon;
grant execute on function public.card_invoice_competencia(date, integer) to authenticated;

-- true quando o cartão existe (visível pela RLS de quem consulta) e a fatura
-- p_month dele não tem nenhuma compra lançada.
create or replace function public.invoice_without_detail(p_card_id uuid, p_month text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from public.credit_cards c
    where c.id = p_card_id
      and not exists (
        select 1 from public.transactions p
        where p.card_id = c.id
          and p.user_id = c.user_id
          and p.type = 'saida'
          and p.paid_invoice_month is null
          and p.deleted_at is null
          and public.card_invoice_competencia(p.date, c.closing_day) = p_month
      )
  );
$$;

revoke all on function public.invoice_without_detail(uuid, text) from public, anon;
grant execute on function public.invoice_without_detail(uuid, text) to authenticated;

create or replace function public.dashboard_totals(p_from date, p_to date)
returns table (income_cents bigint, expense_cents bigint, net_all_cents bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with t as (
    select tx.*,
      (tx.paid_invoice_month is null
        or public.invoice_without_detail(tx.card_id, tx.paid_invoice_month)) as counts_as_expense
    from public.transactions tx
    where tx.user_id = auth.uid()
      and tx.deleted_at is null
  )
  select
    coalesce(sum(t.value_cents) filter (
      where t.type = 'entrada' and t.date between p_from and p_to
        and not public.is_investment_movement(t.type, t.category, t.description)), 0)::bigint,
    coalesce(sum(t.value_cents) filter (
      where t.type = 'saida' and t.counts_as_expense
        and t.date between p_from and p_to
        and not public.is_investment_movement(t.type, t.category, t.description)), 0)::bigint,
    coalesce(sum(case
      when t.type = 'entrada' then t.value_cents
      when t.type = 'saida' and t.counts_as_expense then -t.value_cents
      else 0
    end), 0)::bigint
  from t;
$$;

revoke all on function public.dashboard_totals(date, date) from public, anon;
grant execute on function public.dashboard_totals(date, date) to authenticated;

create or replace view public.monthly_totals
with (security_invoker = true)
as
select
  user_id,
  to_char(date, 'YYYY-MM') as month,
  coalesce(sum(value_cents) filter (where type = 'entrada'), 0)::bigint as income_cents,
  coalesce(sum(value_cents) filter (where type = 'saida'
    and (paid_invoice_month is null or public.invoice_without_detail(card_id, paid_invoice_month))), 0)::bigint as expense_cents,
  count(*) filter (where type <> 'transferencia')::bigint as tx_count
from public.transactions
where deleted_at is null
group by user_id, to_char(date, 'YYYY-MM');

create or replace view public.monthly_category_totals
with (security_invoker = true)
as
select
  user_id,
  to_char(date, 'YYYY-MM') as month,
  category,
  sum(value_cents)::bigint as expense_cents
from public.transactions
where deleted_at is null and type = 'saida'
  and (paid_invoice_month is null or public.invoice_without_detail(card_id, paid_invoice_month))
group by user_id, to_char(date, 'YYYY-MM'), category;

revoke all on public.monthly_totals, public.monthly_category_totals from anon;
grant select on public.monthly_totals, public.monthly_category_totals to authenticated;
