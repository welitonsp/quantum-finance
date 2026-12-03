-- Testes do ajuste pelo saldo do extrato (apply_statement_balance): extrato OFX
-- importado sem conta + saldo final do banco => conta com o saldo do banco,
-- sem contar duas vezes; lançamentos de outra origem/período ficam como estão;
-- transferência posterior preservada; conta alheia, período inválido e MFA.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_saldo_do_extrato.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-0000000000d2');

-- conta criada "hoje" com saldo 0, como o usuário faz antes de importar
insert into public.accounts (id, user_id, name, type, balance_cents, opening_date) values
  ('00000000-0000-0000-0000-00000000a0d1', '00000000-0000-0000-0000-0000000000d1', 'Itaú',     'corrente', 0, '2026-11-30'),
  ('00000000-0000-0000-0000-00000000a0d2', '00000000-0000-0000-0000-0000000000d1', 'Poupança', 'poupanca', 0, '2026-11-30'),
  ('00000000-0000-0000-0000-00000000a0d3', '00000000-0000-0000-0000-0000000000d2', 'Alheia',   'corrente', 0, '2026-11-30');

-- extrato de out–nov: saiu mais do que entrou (−30000); banco diz saldo de +120000 em 2026-11-23
insert into public.transactions (user_id, description, value_cents, type, category, date, account_id, source, import_hash) values
  ('00000000-0000-0000-0000-0000000000d1', 'TED salário',  200000, 'entrada', 'Salário', '2026-10-05', null, 'ofx', 'h1'),
  ('00000000-0000-0000-0000-0000000000d1', 'Fatura cartão', 180000, 'saida',  'Outros',  '2026-10-10', null, 'ofx', 'h2'),
  ('00000000-0000-0000-0000-0000000000d1', 'Pix aluguel',    50000, 'saida',  'Moradia', '2026-11-23', null, 'ofx', 'h3'),
  -- fora do período do arquivo e de outra origem: não mudam de conta
  ('00000000-0000-0000-0000-0000000000d1', 'OFX antigo',     1000, 'saida',  'Outros',  '2026-09-01', null, 'ofx', 'h4'),
  ('00000000-0000-0000-0000-0000000000d1', 'Manual',         2000, 'saida',  'Outros',  '2026-10-20', null, 'manual', null);

insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000d1', 'verified');

set local role authenticated;

do $$
declare
  r record;
  v bigint;
  n int;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
  perform set_config('request.jwt.claims', '{"aal":"aal2"}', true);

  -- antes: a linha "sem conta" começa do zero e fica negativa
  select balance_cents into v from public.cash_position('2026-11-23') where account_id is null;
  if v <> -33000 then raise exception 'FALHA: sem conta antes % (esperado -33000)', v; end if;

  select * into r from public.apply_statement_balance('00000000-0000-0000-0000-00000000a0d1', '2026-11-23', 120000, '2026-10-05');
  if r.opening_date <> '2026-10-04' then raise exception 'FALHA: abertura %', r.opening_date; end if;
  if r.linked_count <> 3 then raise exception 'FALHA: % lançamentos vinculados (esperado 3)', r.linked_count; end if;
  -- abertura = 120000 − (200000 − 180000 − 50000) = 150000
  if r.opening_cents <> 150000 then raise exception 'FALHA: saldo de abertura % (esperado 150000)', r.opening_cents; end if;

  select balance_cents into v from public.cash_position('2026-11-23') where account_id = '00000000-0000-0000-0000-00000000a0d1';
  if v <> 120000 then raise exception 'FALHA: saldo da conta % (esperado 120000)', v; end if;

  -- o que ficou sem conta: só o OFX antigo e o manual (sem dupla contagem)
  select balance_cents into v from public.cash_position('2026-11-23') where account_id is null;
  if v <> -3000 then raise exception 'FALHA: sem conta depois % (esperado -3000)', v; end if;

  -- repetir com o mesmo extrato não muda nada
  select * into r from public.apply_statement_balance('00000000-0000-0000-0000-00000000a0d1', '2026-11-23', 120000, '2026-10-05');
  if r.adjustment_cents <> 0 or r.linked_count <> 0 then
    raise exception 'FALHA: reaplicar ajustou % e vinculou %', r.adjustment_cents, r.linked_count;
  end if;

  -- transferência depois do extrato é preservada no reajuste
  perform public.create_transfer('00000000-0000-0000-0000-00000000a0d1', '00000000-0000-0000-0000-00000000a0d2',
                                 20000, '2026-11-24', 'Para poupança', 'teste-saldo-extrato-1');
  select * into r from public.apply_statement_balance('00000000-0000-0000-0000-00000000a0d1', '2026-11-23', 120000, '2026-10-05');
  select balance_cents into v from public.cash_position('2026-11-23') where account_id = '00000000-0000-0000-0000-00000000a0d1';
  if v <> 120000 then raise exception 'FALHA: saldo após transferência e reajuste %', v; end if;

  -- conta alheia: não encontrada
  begin
    perform public.apply_statement_balance('00000000-0000-0000-0000-00000000a0d3', '2026-11-23', 1, '2026-10-05');
    raise exception 'FALHA: ajustou conta alheia';
  exception when no_data_found then null;
  end;

  -- período invertido
  begin
    perform public.apply_statement_balance('00000000-0000-0000-0000-00000000a0d1', '2026-10-01', 1, '2026-10-05');
    raise exception 'FALHA: aceitou período invertido';
  exception when invalid_parameter_value then null;
  end;

  -- sem o segundo fator
  perform set_config('request.jwt.claims', '{"aal":"aal1"}', true);
  begin
    perform public.apply_statement_balance('00000000-0000-0000-0000-00000000a0d1', '2026-11-23', 1, '2026-10-05');
    raise exception 'FALHA: ajustou sem MFA';
  exception when insufficient_privilege then null;
  end;

  -- outro usuário não vê as contas de d1 alteradas por ele
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', true);
  perform set_config('request.jwt.claims', '{}', true);
  select count(*) into n from public.transactions where account_id = '00000000-0000-0000-0000-00000000a0d1';
  if n <> 0 then raise exception 'FALHA: d2 viu % lançamentos de d1', n; end if;
end $$;

reset role;
set local role anon;
do $$
begin
  perform public.apply_statement_balance('00000000-0000-0000-0000-00000000a0d1', '2026-11-23', 1, '2026-10-05');
  raise exception 'FALHA: anon executou apply_statement_balance';
exception when insufficient_privilege then null;
end $$;

rollback;
\echo 'rls_saldo_do_extrato: OK'
