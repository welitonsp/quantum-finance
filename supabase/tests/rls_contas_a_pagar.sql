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

rollback;
\echo 'OK: contas a pagar e lembrete'
