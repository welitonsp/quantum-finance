-- Estorno de cartão não é dinheiro na conta.
--
-- cash_position já deixava a compra no cartão fora do caixa (ela sai no pagamento
-- da fatura), mas somava o estorno (entrada com card_id) como dinheiro recebido.
-- O estorno já abate a fatura, então contava duas vezes: inflava o saldo de Hoje
-- e o "Posso gastar". Só a função muda; nenhum lançamento é alterado.
create or replace function public.cash_position(
  p_today date default (now() at time zone 'America/Sao_Paulo')::date
)
returns table (account_id uuid, balance_cents bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select a.id,
         (a.balance_cents + coalesce((
            select sum(case
                     when t.type = 'entrada' and t.account_id = a.id
                          and (t.card_id is null or t.paid_invoice_month is not null)
                       then t.value_cents
                     when t.type = 'saida' and t.account_id = a.id
                          and (t.card_id is null or t.paid_invoice_month is not null)
                       then -t.value_cents
                     when t.type = 'transferencia' and t.to_account_id = a.id then t.value_cents
                     when t.type = 'transferencia' and t.from_account_id = a.id then -t.value_cents
                     else 0
                   end)
              from public.transactions t
             where t.user_id = a.user_id
               and t.deleted_at is null
               and t.date > a.opening_date
               and t.date <= p_today
               and (t.account_id = a.id or t.to_account_id = a.id or t.from_account_id = a.id)
          ), 0))::bigint
    from public.accounts a
   where a.user_id = auth.uid()
  union all
  select null::uuid,
         coalesce(sum(case
            when t.type = 'entrada' and (t.card_id is null or t.paid_invoice_month is not null)
              then t.value_cents
            when t.type = 'saida' and (t.card_id is null or t.paid_invoice_month is not null)
              then -t.value_cents
            else 0
          end), 0)::bigint
    from public.transactions t
   where t.user_id = auth.uid()
     and t.account_id is null
     and t.deleted_at is null
     and t.date <= p_today;
$$;

revoke all on function public.cash_position(date) from public, anon;
grant execute on function public.cash_position(date) to authenticated;
