-- Estorno de cartão reduz o gasto do mês; não é receita.
--
-- dashboard_totals somava a entrada com card_id como receita: o mês mostrava
-- renda que não existiu e gasto maior que o real. Agora o estorno (crédito
-- explícito no cartão, sem fatura paga) é despesa negativa. Mesma regra de
-- isCardRefund (src/utils/transactionUtils.ts). O líquido de todos os tempos
-- não muda, e nenhum lançamento é alterado.

-- card_credit_line é só texto (não lê tabela). dashboard_totals roda como quem
-- consulta, então o usuário autenticado precisa poder executá-la.
grant execute on function public.card_credit_line(text) to authenticated;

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
        or public.invoice_without_detail(tx.card_id, tx.paid_invoice_month)) as counts_as_expense,
      (tx.type = 'entrada' and tx.card_id is not null and tx.paid_invoice_month is null
        and public.card_credit_line(tx.description)) as is_card_refund
    from public.transactions tx
    where tx.user_id = auth.uid()
      and tx.deleted_at is null
  )
  select
    coalesce(sum(t.value_cents) filter (
      where t.type = 'entrada' and not t.is_card_refund
        and t.date between p_from and p_to
        and not public.is_investment_movement(t.type, t.category, t.description)), 0)::bigint,
    coalesce(sum(case when t.is_card_refund then -t.value_cents else t.value_cents end) filter (
      where (t.is_card_refund or (t.type = 'saida' and t.counts_as_expense))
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
