-- Testes do saldo por conta (cash_position): abertura + lançamentos da conta
-- depois da abertura e até hoje; compra no cartão só sai quando a fatura é paga;
-- transferência conta pela data (sai da origem e entra no destino quando a
-- data chega) e pode ser excluída pelo dono; cada usuário só vê o seu.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_saldo_por_conta.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-0000000000f2');

insert into public.accounts (id, user_id, name, type, balance_cents, opening_date) values
  ('00000000-0000-0000-0000-00000000b0f1', '00000000-0000-0000-0000-0000000000f1', 'Corrente', 'corrente', 300000, '2026-03-01'),
  ('00000000-0000-0000-0000-00000000b0f2', '00000000-0000-0000-0000-0000000000f1', 'Poupança', 'poupanca', 0,      '2026-03-01'),
  ('00000000-0000-0000-0000-00000000b0f3', '00000000-0000-0000-0000-0000000000f2', 'Alheia',   'corrente', 999900, '2026-03-01');

insert into public.credit_cards (id, user_id, name, limit_cents, closing_day, due_day) values
  ('00000000-0000-0000-0000-00000000c0f1', '00000000-0000-0000-0000-0000000000f1', 'Cartão', 500000, 5, 12);

insert into public.transactions (user_id, description, value_cents, type, category, date, account_id, card_id, paid_invoice_month, deleted_at) values
  -- conta corrente do f1
  ('00000000-0000-0000-0000-0000000000f1', 'Antes da abertura', 50000,  'entrada', 'Salário', '2026-02-28', '00000000-0000-0000-0000-00000000b0f1', null, null, null),
  ('00000000-0000-0000-0000-0000000000f1', 'No dia da abertura', 7000,  'saida',   'Outros',  '2026-03-01', '00000000-0000-0000-0000-00000000b0f1', null, null, null),
  ('00000000-0000-0000-0000-0000000000f1', 'Salário',          500000,  'entrada', 'Salário', '2026-03-05', '00000000-0000-0000-0000-00000000b0f1', null, null, null),
  ('00000000-0000-0000-0000-0000000000f1', 'Aluguel',          150000,  'saida',   'Moradia', '2026-03-10', '00000000-0000-0000-0000-00000000b0f1', null, null, null),
  ('00000000-0000-0000-0000-0000000000f1', 'Compra no cartão',  40000,  'saida',   'Lazer',   '2026-03-11', '00000000-0000-0000-0000-00000000b0f1', '00000000-0000-0000-0000-00000000c0f1', null, null),
  ('00000000-0000-0000-0000-0000000000f1', 'Fatura paga',       25000,  'saida',   'Outros',  '2026-03-12', '00000000-0000-0000-0000-00000000b0f1', '00000000-0000-0000-0000-00000000c0f1', '2026-02', null),
  ('00000000-0000-0000-0000-0000000000f1', 'Excluída',          11111,  'saida',   'Outros',  '2026-03-13', '00000000-0000-0000-0000-00000000b0f1', null, null, now()),
  ('00000000-0000-0000-0000-0000000000f1', 'Parcela futura',    30000,  'saida',   'Outros',  '2026-04-20', '00000000-0000-0000-0000-00000000b0f1', null, null, null),
  -- estorno no cartão abate a fatura; não é dinheiro entrando (com ou sem conta)
  ('00000000-0000-0000-0000-0000000000f1', 'Estorno com conta', 3300,  'entrada', 'Reembolso', '2026-03-16', '00000000-0000-0000-0000-00000000b0f1', '00000000-0000-0000-0000-00000000c0f1', null, null),
  ('00000000-0000-0000-0000-0000000000f1', 'Estorno sem conta', 4400,  'entrada', 'Reembolso', '2026-03-16', null, '00000000-0000-0000-0000-00000000c0f1', null, null),
  -- sem conta
  ('00000000-0000-0000-0000-0000000000f1', 'Pix recebido',      20000,  'entrada', 'Outros',  '2026-03-14', null, null, null, null),
  ('00000000-0000-0000-0000-0000000000f1', 'Padaria',            1500,  'saida',   'Alimentação', '2026-03-15', null, null, null, null),
  ('00000000-0000-0000-0000-0000000000f1', 'Cartão sem conta',   9000,  'saida',   'Lazer',   '2026-03-15', null, '00000000-0000-0000-0000-00000000c0f1', null, null),
  ('00000000-0000-0000-0000-0000000000f1', 'Futura sem conta',   5000,  'saida',   'Outros',  '2026-05-01', null, null, null, null);

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';

do $$
declare
  v_corrente bigint;
  v_poupanca bigint;
  v_sem      bigint;
  v_rows     int;
  v_transfer uuid;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);

  select balance_cents into v_corrente from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f1';
  -- 300000 + 500000 − 150000 − 25000 (fatura); sem: antes/no dia da abertura, compra e estorno no cartão, excluída, futura
  if v_corrente <> 625000 then
    raise exception 'FALHA: saldo da corrente % (esperado 625000)', v_corrente;
  end if;

  select balance_cents into v_poupanca from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f2';
  if v_poupanca <> 0 then
    raise exception 'FALHA: saldo da poupança % (esperado 0)', v_poupanca;
  end if;

  select balance_cents into v_sem from public.cash_position('2026-03-31') where account_id is null;
  -- 20000 − 1500; sem compra nem estorno no cartão, nem futura
  if v_sem <> 18500 then
    raise exception 'FALHA: líquido sem conta % (esperado 18500)', v_sem;
  end if;

  -- no fim de abril a parcela futura já saiu
  select balance_cents into v_corrente from public.cash_position('2026-04-30') where account_id = '00000000-0000-0000-0000-00000000b0f1';
  if v_corrente <> 595000 then
    raise exception 'FALHA: saldo da corrente em abril % (esperado 595000)', v_corrente;
  end if;

  -- transferência pela RPC: entra no saldo pela data, sem mexer na abertura
  v_transfer := public.create_transfer('00000000-0000-0000-0000-00000000b0f1', '00000000-0000-0000-0000-00000000b0f2',
                                 100000, '2026-03-20', 'Para poupança', 'teste-saldo-conta-1');
  select balance_cents into v_corrente from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f1';
  select balance_cents into v_poupanca from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f2';
  if v_corrente <> 525000 or v_poupanca <> 100000 then
    raise exception 'FALHA: transferência mudou saldos para % e % (esperado 525000 e 100000)', v_corrente, v_poupanca;
  end if;
  if (select balance_cents from public.accounts where id = '00000000-0000-0000-0000-00000000b0f1') <> 300000 then
    raise exception 'FALHA: transferência mexeu no saldo de abertura';
  end if;

  -- transferência com data futura só conta quando a data chega
  perform public.create_transfer('00000000-0000-0000-0000-00000000b0f1', '00000000-0000-0000-0000-00000000b0f2',
                                 50000, '2026-04-10', 'Agendada', 'teste-saldo-conta-2');
  select balance_cents into v_corrente from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f1';
  if v_corrente <> 525000 then
    raise exception 'FALHA: transferência futura já saiu: %', v_corrente;
  end if;
  select balance_cents into v_corrente from public.cash_position('2026-04-30') where account_id = '00000000-0000-0000-0000-00000000b0f1';
  select balance_cents into v_poupanca from public.cash_position('2026-04-30') where account_id = '00000000-0000-0000-0000-00000000b0f2';
  if v_corrente <> 445000 or v_poupanca <> 150000 then
    raise exception 'FALHA: em abril % e % (esperado 445000 e 150000)', v_corrente, v_poupanca;
  end if;

  -- transferência com data antes da abertura já está no saldo de abertura
  perform public.create_transfer('00000000-0000-0000-0000-00000000b0f1', '00000000-0000-0000-0000-00000000b0f2',
                                 7777, '2026-02-15', 'Antiga', 'teste-saldo-conta-3');
  select balance_cents into v_corrente from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f1';
  if v_corrente <> 525000 then
    raise exception 'FALHA: transferência antes da abertura contou: %', v_corrente;
  end if;

  -- o dono exclui a transferência de março: o saldo volta
  update public.transactions set deleted_at = now()
   where idempotency_key = 'teste-saldo-conta-1';
  if not found then raise exception 'FALHA: dono não excluiu a transferência'; end if;
  select balance_cents into v_corrente from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f1';
  select balance_cents into v_poupanca from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f2';
  if v_corrente <> 625000 or v_poupanca <> 0 then
    raise exception 'FALHA: depois de excluir % e % (esperado 625000 e 0)', v_corrente, v_poupanca;
  end if;

  -- Repetir a criação não deve desfazer uma exclusão posterior.
  if public.create_transfer('00000000-0000-0000-0000-00000000b0f1', '00000000-0000-0000-0000-00000000b0f2',
                            100000, '2026-03-20', 'Para poupança', 'teste-saldo-conta-1') is distinct from v_transfer
     or not exists (select from public.transactions where id = v_transfer and deleted_at is not null)
     or (select count(*) from public.transactions where idempotency_key = 'teste-saldo-conta-1') <> 1 then
    raise exception 'FALHA: repetição mudou ou duplicou transferência excluída';
  end if;

  -- Restaurar explicitamente reaplica o débito e o crédito uma única vez.
  update public.transactions set deleted_at = null where id = v_transfer;
  if not found then raise exception 'FALHA: dono não restaurou a transferência'; end if;
  select balance_cents into v_corrente from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f1';
  select balance_cents into v_poupanca from public.cash_position('2026-03-31') where account_id = '00000000-0000-0000-0000-00000000b0f2';
  if v_corrente is distinct from 525000 or v_poupanca is distinct from 100000 then
    raise exception 'FALHA: depois de restaurar % e % (esperado 525000 e 100000)', v_corrente, v_poupanca;
  end if;

  -- só as próprias contas (2) + a linha sem conta
  select count(*) into v_rows from public.cash_position('2026-03-31');
  if v_rows <> 3 then
    raise exception 'FALHA: % linhas para f1 (esperado 3)', v_rows;
  end if;

  -- outro usuário: só a própria conta, sem lançamentos
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
  select count(*) into v_rows from public.cash_position('2026-03-31') where account_id is not null;
  select balance_cents into v_corrente from public.cash_position('2026-03-31') where account_id is not null;
  if v_rows <> 1 or v_corrente <> 999900 then
    raise exception 'FALHA: f2 viu % contas, saldo %', v_rows, v_corrente;
  end if;

  -- sem login: nenhuma conta e líquido zero
  perform set_config('request.jwt.claim.sub', '', true);
  select count(*) into v_rows from public.cash_position('2026-03-31') where account_id is not null;
  select balance_cents into v_sem from public.cash_position('2026-03-31') where account_id is null;
  if v_rows <> 0 or v_sem <> 0 then
    raise exception 'FALHA: sem login viu contas ou saldo';
  end if;
end $$;

-- anon não executa
reset role;
set local role anon;
do $$
begin
  perform public.cash_position('2026-03-31');
  raise exception 'FALHA: anon executou cash_position';
exception when insufficient_privilege then null;
end $$;

rollback;
\echo 'rls_saldo_por_conta: OK'
