-- =============================================================================
-- Quantum Finance — aplicação e resgate fora dos totais do painel
-- Decisão do dono (04/12/2026): aplicação de investimento não é gasto e resgate
-- não é receita; o dinheiro só muda de lugar. A aplicação de R$ 4.500 de
-- outubro aparecia em "Saídas (Mês)" no painel Hoje.
--
-- 1. is_investment_movement: a mesma regra de isInvestmentMovement no app
--    (src/utils/transactionUtils.ts):
--    * saída na categoria Investimento (aporte);
--    * descrição com "resgate", "res aplic" ou "aplic"/"aplicação"/"aplicações",
--      sem acento e sem diferenciar maiúsculas;
--    * descrição que fala de rendimento ("rend pago aplic aut") NÃO é
--      movimentação: é receita de verdade.
-- 2. dashboard_totals: receita e despesa do período deixam de contar essas
--    movimentações. net_all_cents NÃO muda: é a variação do caixa, e a
--    aplicação tirou dinheiro da conta.
--
-- Mesma assinatura e mesmo retorno (sem DROP). Só leitura, security invoker.
-- =============================================================================

create or replace function public.is_investment_movement(p_type text, p_category text, p_description text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_type = 'saida' and lower(btrim(coalesce(p_category, ''))) = 'investimento' then true
    else (
      with d as (
        select lower(translate(coalesce(p_description, ''),
          'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇç',
          'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc')) as s
      )
      select case
        when d.s ~ '\mrend' then false
        else d.s ~ '\mresgate\M|\mres aplic|\maplic(acao|acoes)?\M'
      end
      from d
    )
  end;
$$;

revoke all on function public.is_investment_movement(text, text, text) from public, anon;
grant execute on function public.is_investment_movement(text, text, text) to authenticated;

create or replace function public.dashboard_totals(p_from date, p_to date)
returns table (income_cents bigint, expense_cents bigint, net_all_cents bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    coalesce(sum(t.value_cents) filter (
      where t.type = 'entrada' and t.date between p_from and p_to
        and not public.is_investment_movement(t.type, t.category, t.description)), 0)::bigint,
    coalesce(sum(t.value_cents) filter (
      where t.type = 'saida' and t.paid_invoice_month is null
        and t.date between p_from and p_to
        and not public.is_investment_movement(t.type, t.category, t.description)), 0)::bigint,
    coalesce(sum(case
      when t.type = 'entrada' then t.value_cents
      when t.type = 'saida' and t.paid_invoice_month is null then -t.value_cents
      else 0
    end), 0)::bigint
  from public.transactions t
  where t.user_id = auth.uid()
    and t.deleted_at is null;
$$;

revoke all on function public.dashboard_totals(date, date) from public, anon;
grant execute on function public.dashboard_totals(date, date) to authenticated;
