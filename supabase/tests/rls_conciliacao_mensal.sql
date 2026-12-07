-- Testes do fechamento do mês (reconcile_account): saldo do app no fim do mês,
-- diferença para o extrato, pendentes não conciliados, regravar o mesmo mês,
-- cliente não grava direto, conta alheia recusada, MFA exigido.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_conciliacao_mensal.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-0000000000e2');

insert into public.accounts (id, user_id, name, type, balance_cents, opening_date) values
  ('00000000-0000-0000-0000-00000000a0e1', '00000000-0000-0000-0000-0000000000e1', 'Corrente', 'corrente', 100000, '2026-01-31'),
  ('00000000-0000-0000-0000-00000000a0e2', '00000000-0000-0000-0000-0000000000e2', 'Alheia',   'corrente', 0,      '2026-01-31');

insert into public.credit_cards (id, user_id, name, limit_cents, closing_day, due_day) values
  ('00000000-0000-0000-0000-00000000c0e1', '00000000-0000-0000-0000-0000000000e1', 'Cartão', 500000, 5, 12);

insert into public.transactions (user_id, description, value_cents, type, category, date, account_id, card_id, reconciliation_status) values
  ('00000000-0000-0000-0000-0000000000e1', 'Salário',   300000, 'entrada', 'Salário', '2026-02-05', '00000000-0000-0000-0000-00000000a0e1', null, 'reconciled'),
  ('00000000-0000-0000-0000-0000000000e1', 'Aluguel',   120000, 'saida',   'Moradia', '2026-02-10', '00000000-0000-0000-0000-00000000a0e1', null, null),
  ('00000000-0000-0000-0000-0000000000e1', 'No cartão',  9000,  'saida',   'Lazer',   '2026-02-11', '00000000-0000-0000-0000-00000000a0e1', '00000000-0000-0000-0000-00000000c0e1', null),
  ('00000000-0000-0000-0000-0000000000e1', 'Março',      5000,  'saida',   'Outros',  '2026-03-02', '00000000-0000-0000-0000-00000000a0e1', null, null);

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';

do $$
declare
  r record;
  n int;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);

  -- fevereiro: 100000 + 300000 − 120000 = 280000; extrato mostra 279000
  select * into r from public.reconcile_account('00000000-0000-0000-0000-00000000a0e1', '2026-02', 279000);
  if r.reference_date <> '2026-02-28' then raise exception 'FALHA: data de referência %', r.reference_date; end if;
  if r.computed_cents <> 280000 then raise exception 'FALHA: saldo do app % (esperado 280000)', r.computed_cents; end if;
  if r.difference_cents <> -1000 then raise exception 'FALHA: diferença % (esperado -1000)', r.difference_cents; end if;
  -- só o aluguel está pendente (salário conciliado; compra no cartão não mexe na conta)
  if r.pending_count <> 1 then raise exception 'FALHA: pendentes % (esperado 1)', r.pending_count; end if;

  -- corrigido o extrato, regrava o mesmo mês sem duplicar
  select * into r from public.reconcile_account('00000000-0000-0000-0000-00000000a0e1', '2026-02', 280000);
  if r.difference_cents <> 0 then raise exception 'FALHA: diferença deveria zerar'; end if;
  select count(*) into n from public.account_reconciliations;
  if n <> 1 then raise exception 'FALHA: % registros (esperado 1)', n; end if;
  if (select difference_cents from public.account_reconciliations) <> 0 then
    raise exception 'FALHA: diferença gravada errada';
  end if;

  -- antes da abertura e mês futuro são recusados
  begin
    perform public.reconcile_account('00000000-0000-0000-0000-00000000a0e1', '2025-12', 0);
    raise exception 'FALHA: aceitou mês antes da abertura';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.reconcile_account('00000000-0000-0000-0000-00000000a0e1', '2999-01', 0);
    raise exception 'FALHA: aceitou mês futuro';
  exception when invalid_parameter_value then null;
  end;

  -- conta de outro usuário
  begin
    perform public.reconcile_account('00000000-0000-0000-0000-00000000a0e2', '2026-02', 0);
    raise exception 'FALHA: conciliou conta alheia';
  exception when no_data_found then null;
  end;

  -- cliente não grava direto (o saldo do app vem do servidor)
  begin
    insert into public.account_reconciliations (account_id, month, reference_date, statement_cents, computed_cents)
    values ('00000000-0000-0000-0000-00000000a0e1', '2026-03', '2026-03-31', 1, 1);
    raise exception 'FALHA: cliente inseriu conciliação';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.account_reconciliations set computed_cents = 1;
    raise exception 'FALHA: cliente alterou conciliação';
  exception when insufficient_privilege then null;
  end;

  -- outro usuário não vê
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', true);
  select count(*) into n from public.account_reconciliations;
  if n <> 0 then raise exception 'FALHA: e2 viu conciliação de e1'; end if;
end $$;

-- com TOTP verificado e sessão só com senha, a função recusa
reset role;
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000e1', 'verified');
set local role authenticated;
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
  perform set_config('request.jwt.claims', '{"aal":"aal1"}', true);
  begin
    perform public.reconcile_account('00000000-0000-0000-0000-00000000a0e1', '2026-02', 0);
    raise exception 'FALHA: conciliou sem o segundo fator';
  exception when insufficient_privilege then null;
  end;
end $$;

-- anon não chama
reset role;
set local role anon;
do $$ begin
  perform public.reconcile_account('00000000-0000-0000-0000-00000000a0e1', '2026-02', 0);
  raise exception 'FALHA: anon chamou reconcile_account';
exception when insufficient_privilege then null;
end $$;

rollback;
\echo 'rls_conciliacao_mensal: OK'
