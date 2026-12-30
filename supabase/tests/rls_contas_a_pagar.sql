-- Contas a pagar e lembrete: situação de cada conta, pagamento sem duplicar,
-- desfazer, faturas, isolamento entre usuários e montagem do aviso.
-- Dados fictícios. Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_contas_a_pagar.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000b1101'), ('00000000-0000-0000-0000-0000000b1102');

create temp table hoje as select (now() at time zone 'America/Sao_Paulo')::date as d;
grant select on hoje to authenticated;

insert into public.accounts (id, user_id, name, type, balance_cents, opening_date) values
  ('00000000-0000-0000-0000-0000000b11a1', '00000000-0000-0000-0000-0000000b1101', 'Corrente', 'corrente', 0, '2020-01-01'),
  ('00000000-0000-0000-0000-0000000b11a2', '00000000-0000-0000-0000-0000000b1102', 'Alheia',   'corrente', 0, '2020-01-01');

-- avulsa vencida ontem, avulsa que vence hoje, avulsa de amanhã, e uma alheia
insert into public.recurring_tasks (id, user_id, description, value_cents, category, type, frequency, due_day, start_date, end_date, auto_post)
select v.id::uuid, v.u::uuid, v.n, 10000, 'Moradia', 'saida', 'mensal', extract(day from h.d + v.k)::int, h.d + v.k, h.d + v.k, false
  from hoje h, (values
    ('00000000-0000-0000-0000-0000000b11b1', '00000000-0000-0000-0000-0000000b1101', 'Vencida', -1),
    ('00000000-0000-0000-0000-0000000b11b2', '00000000-0000-0000-0000-0000000b1101', 'De hoje', 0),
    ('00000000-0000-0000-0000-0000000b11b3', '00000000-0000-0000-0000-0000000b1101', 'De amanhã', 1),
    ('00000000-0000-0000-0000-0000000b11b9', '00000000-0000-0000-0000-0000000b1102', 'Alheia', 0)) as v(id, u, n, k);

-- conta que espera confirmação não pode ser receita, de cartão nem sem início
do $$ begin
  insert into public.recurring_tasks (user_id, description, value_cents, category, type, due_day, auto_post)
  values ('00000000-0000-0000-0000-0000000b1101', 'Sem início', 100, 'Outros', 'saida', 1, false);
  raise exception 'FALHA: aceitou conta manual sem início';
exception when check_violation then null;
end $$;

-- o agendador não lança conta que espera confirmação
do $$ begin
  if public.run_due_recurring_tasks((select d from hoje)) <> 0 then
    raise exception 'FALHA: agendador lançou conta manual';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b1101', true) \g /dev/null
select set_config('request.jwt.claims', '{"aal":"aal1"}', true) \g /dev/null
do $$ begin
  perform public.my_bills();
  raise exception 'FALHA: leu contas sem o código';
exception when insufficient_privilege then null;
end $$;
select set_config('request.jwt.claims', '{"aal":"aal2"}', true) \g /dev/null

do $$
declare
  d date := (select h.d from hoje h);
  m text := to_char(d - 1, 'YYYY-MM');
  task uuid := '00000000-0000-0000-0000-0000000b11b1';
  acct uuid := '00000000-0000-0000-0000-0000000b11a1';
  tx uuid; tx2 uuid; existente uuid; s text;
begin
  select string_agg(b ->> 'description' || '=' || (b ->> 'status'), ',' order by b ->> 'due_date') into s from public.my_bills() b;
  if s is distinct from 'Vencida=atrasada,De hoje=a_vencer,De amanhã=a_vencer' then raise exception 'FALHA: situação: %', s; end if;

  begin
    perform public.pay_bill('00000000-0000-0000-0000-0000000b11b9', to_char(d, 'YYYY-MM'), 10000, d);
    raise exception 'FALHA: pagou conta alheia';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    perform public.pay_bill(task, m, 10000, d + 1);
    raise exception 'FALHA: aceitou pagamento no futuro';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.pay_bill(task, m, 10000, d, '00000000-0000-0000-0000-0000000b11a2');
    raise exception 'FALHA: aceitou conta bancária alheia';
  exception when foreign_key_violation then null;
  end;

  -- valor pago diferente do previsto (com juros) e toque repetido
  tx := public.pay_bill(task, m, 10250, d, acct);
  if public.pay_bill(task, m, 10250, d, acct) is distinct from tx then raise exception 'FALHA: toque repetido duplicou'; end if;
  if not exists (select 1 from public.transactions where id = tx and value_cents = 10250 and date = d and account_id = acct and not is_recurring) then
    raise exception 'FALHA: lançamento do pagamento';
  end if;
  if not exists (select 1 from public.my_bills() b where b ->> 'ref_id' = task::text and b ->> 'status' = 'paga'
                  and (b ->> 'amount_cents')::bigint = 10250 and (b ->> 'can_undo')::boolean) then
    raise exception 'FALHA: conta paga não aparece como paga';
  end if;

  -- desfazer apaga o lançamento criado e reabre a conta
  perform public.undo_bill_payment(task, m);
  if exists (select 1 from public.transactions where id = tx and deleted_at is null) then raise exception 'FALHA: desfazer deixou o lançamento'; end if;
  if (select last_executed_month from public.recurring_tasks where id = task) is not null then raise exception 'FALHA: mês continuou pago'; end if;

  -- lançamento já existente: liga sem duplicar; desfazer não apaga
  insert into public.transactions (description, value_cents, type, category, date)
  values ('BOLETO EXTRATO', 10000, 'saida', 'Moradia', d) returning id into existente;
  if public.pay_bill(task, m, 10000, d, null, existente) is distinct from existente then raise exception 'FALHA: não ligou'; end if;
  begin
    perform public.pay_bill('00000000-0000-0000-0000-0000000b11b2', to_char(d, 'YYYY-MM'), 10000, d, null, existente);
    raise exception 'FALHA: ligou o mesmo lançamento a duas contas';
  exception when unique_violation then null;
  end;
  perform public.undo_bill_payment(task, m);
  if not exists (select 1 from public.transactions where id = existente and deleted_at is null) then raise exception 'FALHA: desfazer apagou o extrato'; end if;

  -- lançamento apagado em Movimentações: a conta reabre e pode ser paga de novo
  tx := public.pay_bill(task, m, 10000, d);
  update public.transactions set deleted_at = now() where id = tx;
  if not exists (select 1 from public.my_bills() b where b ->> 'ref_id' = task::text and b ->> 'status' = 'atrasada') then
    raise exception 'FALHA: conta não reabriu';
  end if;
  tx2 := public.pay_bill(task, m, 10000, d);
  if tx2 = tx then raise exception 'FALHA: reaproveitou lançamento apagado'; end if;
  perform public.undo_bill_payment(task, m);

  begin
    perform 1 from public.push_server;
    raise exception 'FALHA: leu as chaves de envio';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.bills_of('00000000-0000-0000-0000-0000000b1102', d);
    raise exception 'FALHA: leu contas de outro usuário';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.request_test_push();
    raise exception 'FALHA: teste sem aparelho';
  exception when sqlstate 'P0002' then null;
  end;
  insert into public.push_tokens (token) values ('{"endpoint":"https://web.push.apple.com/ficticio"}');
  perform public.request_test_push();
end $$;
reset role;

-- aviso: um por dia, só com quantidades, só para quem tem aparelho
do $$
declare d date := (select h.d from hoje h);
begin
  if public.queue_bill_reminders(d) <> 1 or public.queue_bill_reminders(d) <> 0 then raise exception 'FALHA: aviso repetido ou ausente'; end if;
  if (select body from public.push_outbox where dedupe_key = 'contas-' || d) is distinct from
     '1 conta vence hoje · 1 conta vence amanhã · 1 conta atrasada' then
    raise exception 'FALHA: texto %', (select body from public.push_outbox where dedupe_key = 'contas-' || d);
  end if;
  if (select count(*) from public.push_outbox) <> 2 then raise exception 'FALHA: fila'; end if;
  -- só atraso antigo: não repete aviso
  if public.queue_bill_reminders(d + 5) <> 0 then raise exception 'FALHA: aviso diário de atraso antigo'; end if;
end $$;

-- datas fixas: conta mensal com um mês em atraso, automática e faturas
insert into public.recurring_tasks (id, user_id, description, value_cents, category, type, frequency, due_day, start_date, auto_post) values
  ('00000000-0000-0000-0000-0000000b12b1', '00000000-0000-0000-0000-0000000b1102', 'Condomínio', 50000, 'Moradia', 'saida', 'mensal', 10, '2025-01-10', false),
  ('00000000-0000-0000-0000-0000000b12b2', '00000000-0000-0000-0000-0000000b1102', 'Internet',    9990, 'Moradia', 'saida', 'mensal', 20, '2025-01-20', true);
insert into public.credit_cards (id, user_id, name, closing_day, due_day) values
  ('00000000-0000-0000-0000-0000000b12c1', '00000000-0000-0000-0000-0000000b1102', 'Cartão', 5, 15);
insert into public.transactions (user_id, description, value_cents, type, category, date, card_id, paid_invoice_month) values
  ('00000000-0000-0000-0000-0000000b1102', 'Compra jan',        30000, 'saida',   'Lazer', '2025-01-20', '00000000-0000-0000-0000-0000000b12c1', null),
  ('00000000-0000-0000-0000-0000000b1102', 'Estorno loja',       5000, 'entrada', 'Lazer', '2025-01-21', '00000000-0000-0000-0000-0000000b12c1', null),
  ('00000000-0000-0000-0000-0000000b1102', 'Pagamento recebido', 9999, 'entrada', 'Lazer', '2025-01-22', '00000000-0000-0000-0000-0000000b12c1', null),
  ('00000000-0000-0000-0000-0000000b1102', 'Compra fev',         7000, 'saida',   'Lazer', '2025-02-06', '00000000-0000-0000-0000-0000000b12c1', null);
do $$
declare u uuid := '00000000-0000-0000-0000-0000000b1102'; s text;
begin
  select string_agg(concat_ws(':', description, month, due_date, status, amount_cents, partial), ' ' order by due_date, description) into s
    from public.bills_of(u, '2025-02-12') where description <> 'Alheia';
  if s is distinct from 'Condomínio:2025-01:2025-01-10:atrasada:50000:f Condomínio:2025-02:2025-02-10:atrasada:50000:f Cartão:2025-01:2025-02-15:a_vencer:25000:f Internet:2025-02:2025-02-20:a_vencer:9990:f Condomínio:2025-03:2025-03-10:a_vencer:50000:f Cartão:2025-02:2025-03-15:a_vencer:7000:t' then
    raise exception 'FALHA: datas fixas: %', s;
  end if;
  -- vencida sem pagamento ligado: conferir, não acusar atraso
  if (select status from public.bills_of(u, '2025-02-16') where kind = 'cartao' and month = '2025-01') is distinct from 'a_conferir' then
    raise exception 'FALHA: fatura vencida';
  end if;
  insert into public.transactions (user_id, description, value_cents, type, category, date, card_id, paid_invoice_month)
  values (u, 'Pagto fatura', 25000, 'saida', 'Outros', '2025-02-14', '00000000-0000-0000-0000-0000000b12c1', '2025-01');
  if (select status || paid_on from public.bills_of(u, '2025-02-16') where kind = 'cartao' and month = '2025-01') is distinct from 'paga2025-02-14' then
    raise exception 'FALHA: fatura paga';
  end if;
end $$;

-- parcelas de Dívidas: datas fixas (o gatilho trocaria a data de criação, por isso fica desligado aqui)
set local session_replication_role = replica;
insert into public.debts (id, user_id, name, total_cents, remaining_cents, interest_rate, installments, paid_installments, due_day_of_month, start_date, category, created_at) values
  ('00000000-0000-0000-0000-0000000b13d1', '00000000-0000-0000-0000-0000000b1102', 'Carro',   500000, 100000, 0.02, 12, 2, 31, '2024-10-01', 'financiamento', '2025-01-01 12:00-03'),
  ('00000000-0000-0000-0000-0000000b13d2', '00000000-0000-0000-0000-0000000b1102', 'Celular',  30000,  10000, 0,     3, 2,  5, '2024-11-01', 'outro',         '2025-01-01 12:00-03'),
  ('00000000-0000-0000-0000-0000000b13d3', '00000000-0000-0000-0000-0000000b1102', 'Consignado (rubrica 123456)', 90000, 90000, 0, 9, 0, 10, '2025-01-01', 'emprestimo', '2025-01-01 12:00-03'),
  ('00000000-0000-0000-0000-0000000b13d4', '00000000-0000-0000-0000-0000000b1102', 'Quitada',  30000,      0, 0,     3, 3,  5, '2024-11-01', 'outro',         '2025-01-01 12:00-03');
set local session_replication_role = origin;
do $$
declare u uuid := '00000000-0000-0000-0000-0000000b1102'; s text;
begin
  -- dia 31 vira 28 em fevereiro; última parcela aparece uma vez só; consignado e quitada ficam fora
  select string_agg(concat_ws(':', description, month, due_date, status, amount_cents), ' ' order by due_date, description) into s
    from public.bills_of(u, '2025-02-12') where kind = 'divida';
  if s is distinct from 'Carro:2025-01:2025-01-31:a_conferir:11133 Celular:2025-02:2025-02-05:a_conferir:10000 Carro:2025-02:2025-02-28:a_vencer:11133' then
    raise exception 'FALHA: parcelas: %', s;
  end if;
  -- pagamento feito em Dívidas em 02/02 é da parcela de 31/01
  insert into public.debt_payments (user_id, debt_id, amount_cents, applied_cents, counts_installment, installment_applied, paid_on, source)
  values (u, '00000000-0000-0000-0000-0000000b13d1', 11133, 11133, true, true, '2025-02-02', 'manual');
  if (select status || amount_cents || can_undo from public.bills_of(u, '2025-02-12') where ref_id = '00000000-0000-0000-0000-0000000b13d1' and month = '2025-01') is distinct from 'paga11133false' then
    raise exception 'FALHA: pagamento de Dívidas não apareceu';
  end if;
end $$;

-- parcelas: confirmar e desfazer pela tela
insert into public.debts (id, user_id, name, total_cents, remaining_cents, interest_rate, installments, paid_installments, due_day_of_month, start_date, category)
select v.id::uuid, v.u::uuid, v.n, v.r, v.r, v.j, 10, v.p, extract(day from h.d)::int, h.d, 'outro'
  from hoje h, (values
    ('00000000-0000-0000-0000-0000000b14d1', '00000000-0000-0000-0000-0000000b1101', 'Carro', 100000, 0.02, 0),
    ('00000000-0000-0000-0000-0000000b14d2', '00000000-0000-0000-0000-0000000b1101', 'Final', 5000, 0, 9),
    ('00000000-0000-0000-0000-0000000b14d9', '00000000-0000-0000-0000-0000000b1102', 'Alheia', 5000, 0, 0)) as v(id, u, n, r, j, p);
set local role authenticated;
do $$
declare
  d date := (select h.d from hoje h);
  m text := to_char(d, 'YYYY-MM');
  carro uuid := '00000000-0000-0000-0000-0000000b14d1';
  final uuid := '00000000-0000-0000-0000-0000000b14d2';
  tx uuid; existente uuid; r jsonb;
begin
  begin
    perform public.pay_debt_bill('00000000-0000-0000-0000-0000000b14d9', m, 500, d);
    raise exception 'FALHA: pagou dívida alheia';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    perform public.pay_debt_bill(carro, to_char(d + interval '3 months', 'YYYY-MM'), 11133, d);
    raise exception 'FALHA: pagou parcela fora da lista';
  exception when invalid_parameter_value then null;
  end;

  -- 11133 menos 2% de 100000 de juros = 9133 abatidos; toque repetido não duplica
  tx := public.pay_debt_bill(carro, m, 11133, d, '00000000-0000-0000-0000-0000000b11a1');
  if public.pay_debt_bill(carro, m, 11133, d) is distinct from tx then raise exception 'FALHA: parcela em dobro'; end if;
  if (select remaining_cents || ':' || paid_installments from public.debts where id = carro) is distinct from '90867:1' then
    raise exception 'FALHA: saldo da dívida';
  end if;
  if not exists (select 1 from public.transactions where id = tx and value_cents = 11133 and date = d) then raise exception 'FALHA: lançamento da parcela'; end if;
  if not exists (select 1 from public.my_bills() b where b ->> 'ref_id' = carro::text and b ->> 'month' = m and b ->> 'status' = 'paga'
                  and (b ->> 'amount_cents')::bigint = 11133 and (b ->> 'can_undo')::boolean) then
    raise exception 'FALHA: parcela paga não aparece';
  end if;
  begin
    perform public.pay_debt_bill(carro, m, 500, d);
    raise exception 'FALHA: aceitou segundo pagamento';
  exception when unique_violation then null;
  end;
  perform public.undo_debt_bill(carro, m);
  if (select remaining_cents || ':' || paid_installments from public.debts where id = carro) is distinct from '100000:0' then
    raise exception 'FALHA: desfazer não devolveu o saldo';
  end if;
  if exists (select 1 from public.transactions where id = tx and deleted_at is null) then raise exception 'FALHA: desfazer deixou o lançamento'; end if;
  begin
    perform public.undo_debt_bill(carro, m);
    raise exception 'FALHA: desfez duas vezes';
  exception when sqlstate 'P0002' then null;
  end;

  -- desfazer pela tela Dívidas acerta o saldo e o gasto, como em Contas a pagar
  tx := public.pay_debt_bill(carro, m, 11133, d);
  r := public.undo_debt_payment((select id from public.debt_payments where transaction_id = tx and undone_at is null));
  if (select remaining_cents || ':' || paid_installments from public.debts where id = carro) is distinct from '100000:0' then
    raise exception 'FALHA: Dívidas não devolveu o saldo';
  end if;
  if exists (select 1 from public.transactions where id = tx and deleted_at is null) then raise exception 'FALHA: Dívidas deixou o lançamento'; end if;
  if not (r ->> 'transaction_removed')::boolean then raise exception 'FALHA: Dívidas não avisou que tirou o lançamento'; end if;
  insert into public.transactions (description, value_cents, type, category, date)
  values ('PIX PARCELA', 11133, 'saida', 'Outros', d) returning id into existente;
  perform public.pay_debt_bill(carro, m, 11133, d, null, existente);
  r := public.undo_debt_payment((select id from public.debt_payments where transaction_id = existente and undone_at is null));
  if not exists (select 1 from public.transactions where id = existente and deleted_at is null) then raise exception 'FALHA: Dívidas apagou o extrato'; end if;
  if (r ->> 'transaction_removed')::boolean then raise exception 'FALHA: Dívidas disse que tirou o extrato'; end if;

  -- última parcela: menos que o saldo é recusado e nada fica gravado
  begin
    perform public.pay_debt_bill(final, m, 4000, d);
    raise exception 'FALHA: última parcela parcial';
  exception when invalid_parameter_value then null;
  end;
  if exists (select 1 from public.transactions where description = 'Final') then raise exception 'FALHA: lançamento sem pagamento'; end if;
  insert into public.transactions (description, value_cents, type, category, date)
  values ('PIX LOJA', 5000, 'saida', 'Outros', d) returning id into existente;
  perform public.pay_debt_bill(final, m, 5000, d, null, existente);
  if (select active from public.debts where id = final) then raise exception 'FALHA: dívida não quitou'; end if;
  begin
    perform public.pay_debt_bill(carro, m, 5000, d, null, existente);
    raise exception 'FALHA: mesmo lançamento em duas dívidas';
  exception when unique_violation then null;
  end;
  perform public.undo_debt_bill(final, m);
  if not (select active from public.debts where id = final) then raise exception 'FALHA: dívida não reabriu'; end if;
  if not exists (select 1 from public.transactions where id = existente and deleted_at is null) then raise exception 'FALHA: desfazer apagou o extrato'; end if;
end $$;
reset role;

-- financiamento SAC: parcela = saldo/faltam + juros + taxas; depósito com sobra não adianta a dívida
insert into public.debts (id, user_id, name, total_cents, remaining_cents, interest_rate, installments, paid_installments, due_day_of_month, start_date, category, amortization, monthly_fee_cents)
select '00000000-0000-0000-0000-0000000b15d1', '00000000-0000-0000-0000-0000000b1101', 'Imovel', 20000000, 12000000, 0.005, 200, 80, extract(day from h.d)::int, h.d, 'financiamento', 'sac', 1500 from hoje h;
set local role authenticated;
do $$
declare
  d date := (select h.d from hoje h);
  m text := to_char((select h.d from hoje h), 'YYYY-MM');
  imovel constant uuid := '00000000-0000-0000-0000-0000000b15d1';
  pix uuid;
begin
  -- 100000 de amortização + 60000 de juros + 1500 de taxas
  if (select (b ->> 'amount_cents')::bigint from public.my_bills() b where b ->> 'ref_id' = imovel::text and b ->> 'month' = m) is distinct from 161500 then
    raise exception 'FALHA: parcela SAC';
  end if;
  insert into public.transactions (description, value_cents, type, category, date)
  values ('PIX PROPRIO', 162000, 'saida', 'Outros', d) returning id into pix;
  if public.pay_debt_bill(imovel, m, 162000, d, null, pix) is distinct from pix then raise exception 'FALHA: não ligou o Pix'; end if;
  if (select remaining_cents || ':' || paid_installments from public.debts where id = imovel) is distinct from '11900000:81' then
    raise exception 'FALHA: abate SAC';
  end if;
  if (select count(*) from public.transactions where description = 'Imovel') <> 0 then raise exception 'FALHA: gasto em dobro'; end if;
  perform public.undo_debt_bill(imovel, m);
  if (select remaining_cents || ':' || paid_installments from public.debts where id = imovel) is distinct from '12000000:80' then
    raise exception 'FALHA: desfazer SAC';
  end if;
  -- pagamento bem menor que a parcela: só entra o que passa dos juros e das taxas
  perform public.pay_debt_bill(imovel, m, 100000, d);
  if (select remaining_cents from public.debts where id = imovel) is distinct from 11961500 then raise exception 'FALHA: parcela SAC menor'; end if;
end $$;
reset role;

-- valor combinado, sem juros: a parcela é o combinado, qualquer valor pago abate inteiro e as parcelas saem do saldo
insert into public.debts (id, user_id, name, total_cents, remaining_cents, interest_rate, installments, paid_installments, due_day_of_month, start_date, category, fixed_payment_cents)
select '00000000-0000-0000-0000-0000000b15e1', '00000000-0000-0000-0000-0000000b1101', 'Fulana', 1120000, 420000, 0, 28, 28, extract(day from h.d)::int, h.d, 'emprestimo', 25000 from hoje h;
set local role authenticated;
do $$
declare
  d date := (select h.d from hoje h);
  m text := to_char((select h.d from hoje h), 'YYYY-MM');
  fulana constant uuid := '00000000-0000-0000-0000-0000000b15e1';
  r jsonb;
begin
  if (select installments from public.debts where id = fulana) is distinct from 45 then raise exception 'FALHA: parcelas pelo saldo'; end if;
  if (select (b ->> 'amount_cents')::bigint from public.my_bills() b where b ->> 'ref_id' = fulana::text and b ->> 'month' = m) is distinct from 25000 then
    raise exception 'FALHA: parcela combinada';
  end if;
  -- o dobro num mês: abate tudo e termina antes
  perform public.pay_debt_bill(fulana, m, 50000, d);
  if (select remaining_cents || ':' || paid_installments || ':' || installments from public.debts where id = fulana) is distinct from '370000:29:44' then
    raise exception 'FALHA: pagamento em dobro';
  end if;
  perform public.undo_debt_bill(fulana, m);
  if (select remaining_cents || ':' || paid_installments || ':' || installments from public.debts where id = fulana) is distinct from '420000:28:45' then
    raise exception 'FALHA: desfazer o dobro';
  end if;
  -- duas parcelas em aberto: a segunda é só o que sobra
  update public.debts set remaining_cents = 35000 where id = fulana;
  if (select array_agg((b ->> 'amount_cents')::bigint order by b ->> 'due_date') from public.my_bills() b where b ->> 'ref_id' = fulana::text)
     is distinct from array[25000, 10000]::bigint[] then raise exception 'FALHA: segunda parcela em aberto'; end if;
  -- prazo de 600: pagar menos estica, sem recusar
  update public.debts set remaining_cents = 1120000, fixed_payment_cents = 1867, paid_installments = 0 where id = fulana;
  r := public.register_debt_payment(fulana, 1, true, d, 'manual', null, '');
  if (select installments from public.debts where id = fulana) is distinct from 601 then raise exception 'FALHA: prazo além de 600'; end if;
  perform public.undo_debt_payment((r ->> 'payment_id')::uuid);
  update public.debts set fixed_payment_cents = 25000, paid_installments = 28 where id = fulana;
  -- na última, pagar menos deixa o resto; quitar e desfazer reabre
  update public.debts set remaining_cents = 20000 where id = fulana;
  if (select (b ->> 'amount_cents')::bigint from public.my_bills() b where b ->> 'ref_id' = fulana::text and b ->> 'month' = m) is distinct from 20000 then
    raise exception 'FALHA: última parcela';
  end if;
  perform public.pay_debt_bill(fulana, m, 15000, d);
  if (select remaining_cents || ':' || active || ':' || (installments - paid_installments) from public.debts where id = fulana) is distinct from '5000:true:1' then
    raise exception 'FALHA: última parcela menor';
  end if;
  r := public.register_debt_payment(fulana, 5000, false, d, 'manual', null, '');
  if (select active from public.debts where id = fulana) then raise exception 'FALHA: não quitou'; end if;
  perform public.undo_debt_payment((r ->> 'payment_id')::uuid);
  if not (select active from public.debts where id = fulana) then raise exception 'FALHA: não reabriu'; end if;
  begin
    update public.debts set interest_rate = 0.01 where id = fulana;
    raise exception 'FALHA: valor combinado com juros';
  exception when check_violation then null;
  end;
end $$;
reset role;

rollback;
\echo 'OK: contas a pagar e lembrete'
