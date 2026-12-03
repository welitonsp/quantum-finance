-- =============================================================================
-- Quantum Finance — saldo da conta ajustado pelo saldo do extrato importado
--
-- Problema: o extrato (OFX) traz só os lançamentos do período. O dinheiro que
-- já estava na conta antes do primeiro lançamento não vira linha. Sem esse
-- número o app começa a conta do zero: num período em que saiu mais do que
-- entrou, o saldo fica negativo mesmo com saldo positivo no banco. Além disso,
-- a importação gravava os lançamentos sem conta (account_id nulo).
--
-- Solução: o arquivo OFX informa o saldo final (<LEDGERBAL>). Esta função,
-- chamada depois da importação com a conta escolhida pelo usuário:
--   1. recua a data de abertura da conta para o dia anterior ao primeiro
--      lançamento do extrato (se ela for mais nova);
--   2. passa para essa conta os lançamentos de extrato OFX importados sem
--      conta no período do arquivo (eles somavam na linha "sem conta" de
--      cash_position, começando do zero);
--   3. corrige o saldo de abertura pela diferença entre o saldo do banco e o
--      saldo calculado (cash_position) na data do extrato. Por ser uma
--      diferença, transferências e lançamentos já refletidos no saldo de
--      abertura continuam valendo.
--
-- security invoker: a RLS "só o dono" e a regra de MFA (0029) valem como em
-- qualquer update do próprio usuário. Sem DROP.
-- =============================================================================

create or replace function public.apply_statement_balance(
  p_account_id      uuid,
  p_statement_date  date,
  p_statement_cents bigint,
  p_first_date      date
)
returns table (opening_date date, opening_cents bigint, linked_count integer, adjustment_cents bigint)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_today    date := (now() at time zone 'America/Sao_Paulo')::date;
  v_opening  date;
  v_linked   integer;
  v_computed bigint;
  v_adjust   bigint;
  v_balance  bigint;
begin
  if v_uid is null then
    raise exception 'login necessário' using errcode = 'QF401';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
  if p_statement_date is null or p_first_date is null
     or p_first_date > p_statement_date or p_statement_date > v_today + 1 then
    raise exception 'período do extrato inválido' using errcode = '22023';
  end if;
  if p_statement_cents is null or abs(p_statement_cents) > 100000000000000 then
    raise exception 'saldo do extrato inválido' using errcode = '22023';
  end if;

  select a.opening_date into v_opening
    from public.accounts a
   where a.id = p_account_id and a.user_id = v_uid
     for update;
  if not found then
    raise exception 'conta não encontrada' using errcode = 'P0002';
  end if;

  v_opening := least(v_opening, p_first_date - 1);
  update public.accounts a
     set opening_date = v_opening
   where a.id = p_account_id and a.user_id = v_uid;

  update public.transactions t
     set account_id = p_account_id
   where t.user_id = v_uid
     and t.account_id is null
     and t.deleted_at is null
     and t.source = 'ofx'
     and t.type in ('entrada', 'saida')
     and t.date between p_first_date and p_statement_date;
  get diagnostics v_linked = row_count;

  select cp.balance_cents into v_computed
    from public.cash_position(p_statement_date) cp
   where cp.account_id = p_account_id;

  v_adjust := p_statement_cents - coalesce(v_computed, 0);

  update public.accounts a
     set balance_cents = a.balance_cents + v_adjust
   where a.id = p_account_id and a.user_id = v_uid
  returning a.balance_cents into v_balance;

  return query select v_opening, v_balance, v_linked, v_adjust;
end;
$$;

revoke all on function public.apply_statement_balance(uuid, date, bigint, date) from public, anon;
grant execute on function public.apply_statement_balance(uuid, date, bigint, date) to authenticated;
