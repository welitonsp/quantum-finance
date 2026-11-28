-- =============================================================================
-- Quantum Finance — fechamento do mês: saldo do extrato x saldo do app
--
-- O usuário informa o saldo que o extrato do banco mostra no fim do mês (ou
-- hoje, no mês corrente). reconcile_account calcula o saldo do app na mesma
-- data (cash_position), guarda os dois e devolve a diferença e quantos
-- lançamentos da conta no mês ainda não foram marcados como conciliados.
-- Diferença zero = mês fechado; diferente de zero = falta lançamento, há
-- duplicidade ou valor errado.
--
-- O saldo do app é calculado no servidor: o cliente não grava na tabela
-- (só lê e apaga os próprios registros). A função é security definer para
-- gravar; por isso confere o dono e o MFA (mfa_ok) por conta própria. Sem DROP.
-- =============================================================================

create table if not exists public.account_reconciliations (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id       uuid not null,
  month            text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  reference_date   date not null,
  statement_cents  bigint not null,
  computed_cents   bigint not null,
  difference_cents bigint generated always as (statement_cents - computed_cents) stored,
  pending_count    integer not null default 0 check (pending_count >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (account_id, month),
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete cascade
);

create index if not exists account_reconciliations_user_idx on public.account_reconciliations (user_id);

alter table public.account_reconciliations enable row level security;
revoke all on public.account_reconciliations from anon;
revoke insert, update on public.account_reconciliations from authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'account_reconciliations' and policyname = 'account_reconciliations_owner_select') then
    create policy account_reconciliations_owner_select on public.account_reconciliations
      for select to authenticated using (user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'account_reconciliations' and policyname = 'account_reconciliations_owner_delete') then
    create policy account_reconciliations_owner_delete on public.account_reconciliations
      for delete to authenticated using (user_id = (select auth.uid()));
  end if;
  -- mesma regra da 0029 para tabela nova: sessão sem o segundo fator não passa
  if not exists (select 1 from pg_policies where tablename = 'account_reconciliations' and policyname = 'account_reconciliations_mfa') then
    create policy account_reconciliations_mfa on public.account_reconciliations
      as restrictive for all to authenticated
      using (public.mfa_ok()) with check (public.mfa_ok());
  end if;
end $$;

create or replace function public.reconcile_account(
  p_account_id      uuid,
  p_month           text,
  p_statement_cents bigint
)
returns table (reference_date date, computed_cents bigint, difference_cents bigint, pending_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_today    date := (now() at time zone 'America/Sao_Paulo')::date;
  v_start    date;
  v_ref      date;
  v_opening  date;
  v_computed bigint;
  v_pending  integer;
begin
  if v_uid is null then
    raise exception 'login necessário' using errcode = 'QF401';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'mês inválido' using errcode = '22023';
  end if;
  if p_statement_cents is null or abs(p_statement_cents) > 100000000000000 then
    raise exception 'saldo do extrato inválido' using errcode = '22023';
  end if;

  v_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  if v_start > v_today then
    raise exception 'mês ainda não começou' using errcode = '22023';
  end if;
  -- fim do mês; no mês corrente, hoje
  v_ref := least((v_start + interval '1 month - 1 day')::date, v_today);

  select a.opening_date into v_opening
    from public.accounts a
   where a.id = p_account_id and a.user_id = v_uid;
  if not found then
    raise exception 'conta não encontrada' using errcode = 'P0002';
  end if;
  if v_ref < v_opening then
    raise exception 'mês anterior ao saldo de abertura da conta' using errcode = '22023';
  end if;

  select cp.balance_cents into v_computed
    from public.cash_position(v_ref) cp
   where cp.account_id = p_account_id;

  -- lançamentos que mexem no saldo da conta no mês e ainda não foram conciliados
  select count(*)::int into v_pending
    from public.transactions t
   where t.user_id = v_uid
     and t.account_id = p_account_id
     and t.deleted_at is null
     and t.date >= v_start and t.date <= v_ref
     and t.date > v_opening
     and t.reconciliation_status is null
     and (t.type = 'entrada' or (t.type = 'saida' and (t.card_id is null or t.paid_invoice_month is not null)));

  insert into public.account_reconciliations as r
    (user_id, account_id, month, reference_date, statement_cents, computed_cents, pending_count)
  values (v_uid, p_account_id, p_month, v_ref, p_statement_cents, v_computed, v_pending)
  on conflict (account_id, month) do update
    set reference_date  = excluded.reference_date,
        statement_cents = excluded.statement_cents,
        computed_cents  = excluded.computed_cents,
        pending_count   = excluded.pending_count,
        updated_at      = now()
  where r.user_id = v_uid;

  return query select v_ref, v_computed, p_statement_cents - v_computed, v_pending;
end;
$$;

revoke all on function public.reconcile_account(uuid, text, bigint) from public, anon;
grant execute on function public.reconcile_account(uuid, text, bigint) to authenticated;
