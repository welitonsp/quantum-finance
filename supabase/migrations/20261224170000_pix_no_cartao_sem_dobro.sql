-- Pix pago com o cartão de crédito não conta em dobro.
--
-- No extrato da conta o banco credita o valor ("CREDITO LIBERAD PIX") e o Pix
-- sai ("PIX CARTAO"); a compra vem na fatura. O par da conta se anula, mas
-- dashboard_totals somava uma ponta na receita e a outra no gasto. Agora as
-- duas ficam de fora. Mesma regra de isCardPixBridge
-- (src/utils/transactionUtils.ts). O líquido de todos os tempos e o saldo das
-- contas não mudam, e nenhum lançamento é alterado.

create or replace function public.card_pix_bridge(p_type text, p_description text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with d as (
    select btrim(translate(upper(coalesce(p_description, '')), 'ÁÀÂÃÉÊÍÓÔÕÚÜÇ', 'AAAAEEIOOOUUC')) as t
  )
  select case p_type
      when 'entrada' then t ~ '^CREDITO LIBERAD[OA]? PIX\M'
      when 'saida' then t ~ '^(PIX CARTAO|EST CRED LIB PIX)\M'
      else false
    end
    from d;
$$;

revoke all on function public.card_pix_bridge(text, text) from public, anon;
grant execute on function public.card_pix_bridge(text, text) to authenticated;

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
        and public.card_credit_line(tx.description)) as is_card_refund,
      (tx.card_id is null and tx.source in ('csv', 'ofx', 'pdf')
        and public.card_pix_bridge(tx.type, tx.description)) as is_pix_bridge
    from public.transactions tx
    where tx.user_id = auth.uid()
      and tx.deleted_at is null
  )
  select
    coalesce(sum(t.value_cents) filter (
      where t.type = 'entrada' and not t.is_card_refund
        and t.date between p_from and p_to
        and not t.is_pix_bridge
        and not public.is_investment_movement(t.type, t.category, t.description)), 0)::bigint,
    coalesce(sum(case when t.is_card_refund then -t.value_cents else t.value_cents end) filter (
      where (t.is_card_refund or (t.type = 'saida' and t.counts_as_expense))
        and t.date between p_from and p_to
        and not t.is_pix_bridge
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
