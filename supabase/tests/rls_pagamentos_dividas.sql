-- Testes de register_debt_payment / register_payroll_installment / undo_debt_payment (dados sintéticos).
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_pagamentos_dividas.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-0000000000d2');

create function pg_temp.login(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, true);
$$;
grant execute on function pg_temp.login(text) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';

select pg_temp.login('00000000-0000-0000-0000-0000000000d1') \g /dev/null
insert into public.debts (id, name, total_cents, remaining_cents, installments, paid_installments, due_day_of_month, start_date, category) values
  ('70000000-0000-0000-0000-000000000001', 'Consignado', 1200000, 1000000, 24, 4, 10, '2026-01-10', 'emprestimo'),
  ('70000000-0000-0000-0000-000000000002', 'Celular', 30000, 30000, 3, 2, 5, '2026-09-05', 'outro');
insert into public.transactions (id, description, value_cents, type, category, date) values
  ('70000000-0000-0000-0000-000000000011', 'Parcela consignado', 50000, 'saida', 'Outros', '2026-12-10');

-- 1) Abater à mão: saldo cai, parcela conta e o histórico guarda tudo
do $$ declare r jsonb; begin
  r := public.register_debt_payment('70000000-0000-0000-0000-000000000001', 12345, true, '2026-12-10', 'manual', null, 'pix');
  if (r->>'remaining_cents')::bigint <> 987655 or (r->>'paid_installments')::int <> 5 or not (r->>'active')::boolean then
    raise exception 'FALHA: abatimento errado %', r;
  end if;
  if (select remaining_cents from public.debts where id = '70000000-0000-0000-0000-000000000001') <> 987655 then
    raise exception 'FALHA: saldo da dívida não mudou';
  end if;
  if (select count(*) from public.debt_payments where debt_id = '70000000-0000-0000-0000-000000000001'
        and applied_cents = 12345 and installment_applied and source = 'manual' and note = 'pix') <> 1 then
    raise exception 'FALHA: histórico não gravado';
  end if;
end $$;

-- 2) O navegador não grava a tabela direto
do $$ begin
  begin
    insert into public.debt_payments (debt_id, amount_cents, applied_cents, paid_on, source)
    values ('70000000-0000-0000-0000-000000000001', 100, 100, '2026-12-10', 'manual');
    raise exception 'FALHA: insert direto aceito';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.debt_payments set applied_cents = 1;
    raise exception 'FALHA: update direto aceito';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 3) Lançamento importado abate uma vez só; desfeito, pode abater de novo
do $$ declare r jsonb; v_pay uuid; begin
  r := public.register_debt_payment('70000000-0000-0000-0000-000000000001', 50000, true, '2026-12-10', 'extrato',
                                    '70000000-0000-0000-0000-000000000011', '');
  v_pay := (r->>'payment_id')::uuid;
  begin
    perform public.register_debt_payment('70000000-0000-0000-0000-000000000001', 50000, true, '2026-12-10', 'extrato',
                                         '70000000-0000-0000-0000-000000000011', '');
    raise exception 'FALHA: mesmo lançamento abateu duas vezes';
  exception when unique_violation then null;
  end;
  r := public.undo_debt_payment(v_pay);
  if (r->>'remaining_cents')::bigint <> 987655 or (r->>'paid_installments')::int <> 5 then
    raise exception 'FALHA: desfazer não devolveu o saldo %', r;
  end if;
  begin
    perform public.undo_debt_payment(v_pay);
    raise exception 'FALHA: desfez duas vezes';
  exception when invalid_parameter_value then null;
  end;
  perform public.register_debt_payment('70000000-0000-0000-0000-000000000001', 50000, true, '2026-12-10', 'extrato',
                                       '70000000-0000-0000-0000-000000000011', '');
end $$;

-- 4) Pagar mais que o saldo: abate só o saldo e quita; desfazer reabre
do $$ declare r jsonb; v_pay uuid; begin
  r := public.register_debt_payment('70000000-0000-0000-0000-000000000002', 40000, true, '2026-12-05', 'cartao', null, '');
  v_pay := (r->>'payment_id')::uuid;
  if (r->>'applied_cents')::bigint <> 30000 or (r->>'remaining_cents')::bigint <> 0 or (r->>'active')::boolean then
    raise exception 'FALHA: quitação errada %', r;
  end if;
  begin
    perform public.register_debt_payment('70000000-0000-0000-0000-000000000002', 100, false, '2026-12-05', 'manual', null, '');
    raise exception 'FALHA: abateu dívida quitada';
  exception when invalid_parameter_value then null;
  end;
  r := public.undo_debt_payment(v_pay);
  if (r->>'remaining_cents')::bigint <> 30000 or (r->>'paid_installments')::int <> 2 or not (r->>'active')::boolean then
    raise exception 'FALHA: desfazer não reabriu a dívida %', r;
  end if;
end $$;

-- 4b) Desfazer um pagamento antigo depois que outro quitou reabre a dívida
do $$ declare r jsonb; v_first uuid; begin
  r := public.register_debt_payment('70000000-0000-0000-0000-000000000002', 12000, false, '2026-12-01', 'manual', null, '');
  v_first := (r->>'payment_id')::uuid;
  r := public.register_debt_payment('70000000-0000-0000-0000-000000000002', 18000, false, '2026-12-02', 'manual', null, '');
  if (r->>'active')::boolean then raise exception 'FALHA: segundo pagamento não quitou %', r; end if;
  r := public.undo_debt_payment(v_first);
  if (r->>'remaining_cents')::bigint <> 12000 or not (r->>'active')::boolean then
    raise exception 'FALHA: desfazer o primeiro deixou a dívida fechada com saldo %', r;
  end if;
  perform public.register_debt_payment('70000000-0000-0000-0000-000000000002', 100, false, '2026-12-03', 'manual', null, '');
end $$;

-- 4c) A última parcela só conta se quitar o saldo
do $$ declare r jsonb; n int := (select count(*) from public.debt_payments); begin
  begin
    perform public.register_debt_payment('70000000-0000-0000-0000-000000000002', 5000, true, '2026-12-04', 'manual', null, '');
    raise exception 'FALHA: última parcela parcial quitou a dívida';
  exception when invalid_parameter_value then null;
  end;
  if (select count(*) from public.debt_payments) <> n then
    raise exception 'FALHA: recusa da última parcela gravou histórico';
  end if;
  if not (select active from public.debts where id = '70000000-0000-0000-0000-000000000002') then
    raise exception 'FALHA: recusa fechou a dívida';
  end if;
  -- sem contar parcela, o pagamento parcial entra e a dívida segue ativa
  r := public.register_debt_payment('70000000-0000-0000-0000-000000000002', 5000, false, '2026-12-04', 'manual', null, '');
  if not (r->>'active')::boolean then raise exception 'FALHA: parcial sem parcela fechou %', r; end if;
  perform public.undo_debt_payment((r->>'payment_id')::uuid);
  -- contando a parcela com o saldo inteiro, quita; desfazer reabre
  r := public.register_debt_payment('70000000-0000-0000-0000-000000000002', 11900, true, '2026-12-04', 'manual', null, '');
  if (r->>'active')::boolean or (r->>'remaining_cents')::bigint <> 0 then raise exception 'FALHA: última parcela cheia não quitou %', r; end if;
  perform public.undo_debt_payment((r->>'payment_id')::uuid);
end $$;

-- 4d) Parcela do contracheque: entra uma vez só, mesmo com duas abas
do $$ declare r jsonb; n int; s bigint; begin
  select paid_installments, remaining_cents into n, s from public.debts where id = '70000000-0000-0000-0000-000000000001';
  r := public.register_payroll_installment('70000000-0000-0000-0000-000000000001', 20000, n, '2026-11-01', 'parcela');
  if (r->>'paid_installments')::int <> n + 1 or (r->>'remaining_cents')::bigint <> s - 20000 then
    raise exception 'FALHA: parcela do contracheque não abateu %', r;
  end if;
  if (select count(*) from public.debt_payments where debt_id = '70000000-0000-0000-0000-000000000001'
        and source = 'contracheque' and installment_applied) <> 1 then
    raise exception 'FALHA: parcela do contracheque fora do histórico';
  end if;
  -- a segunda aba chega com a contagem antiga: recusa sem gravar
  begin
    perform public.register_payroll_installment('70000000-0000-0000-0000-000000000001', 20000, n, '2026-11-01', 'parcela');
    raise exception 'FALHA: a mesma parcela entrou duas vezes';
  exception when invalid_parameter_value then null;
  end;
  if (select paid_installments from public.debts where id = '70000000-0000-0000-0000-000000000001') <> n + 1
     or (select remaining_cents from public.debts where id = '70000000-0000-0000-0000-000000000001') <> s - 20000
     or (select count(*) from public.debt_payments where source = 'contracheque') <> 1 then
    raise exception 'FALHA: recusa da parcela repetida mudou a dívida';
  end if;
  perform public.undo_debt_payment((r->>'payment_id')::uuid);
end $$;

-- 5) Valores e datas inválidos são recusados sem gravar nada
do $$ declare n int := (select count(*) from public.debt_payments); begin
  begin
    perform public.register_debt_payment('70000000-0000-0000-0000-000000000001', 0, false, '2026-12-10', 'manual', null, '');
    raise exception 'FALHA: aceitou valor zero';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.register_debt_payment('70000000-0000-0000-0000-000000000001', 100, false, '2026-12-10', 'pix', null, '');
    raise exception 'FALHA: aceitou origem inventada';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.register_debt_payment('70000000-0000-0000-0000-000000000001', 100, false, null, 'manual', null, '');
    raise exception 'FALHA: aceitou data vazia';
  exception when invalid_parameter_value then null;
  end;
  if (select count(*) from public.debt_payments) <> n then
    raise exception 'FALHA: recusa gravou histórico';
  end if;
end $$;

-- 6) Outra conta não vê nem mexe nas dívidas e pagamentos da primeira
select pg_temp.login('00000000-0000-0000-0000-0000000000d2') \g /dev/null
do $$ begin
  if exists (select 1 from public.debt_payments) then
    raise exception 'FALHA: outra conta vê pagamentos alheios';
  end if;
  begin
    perform public.register_debt_payment('70000000-0000-0000-0000-000000000001', 100, false, '2026-12-10', 'manual', null, '');
    raise exception 'FALHA: outra conta abateu dívida alheia';
  exception when no_data_found then null;
  end;
  begin
    perform public.register_payroll_installment('70000000-0000-0000-0000-000000000001', 100, 0, '2026-12-10', '');
    raise exception 'FALHA: outra conta lançou parcela em dívida alheia';
  exception when no_data_found then null;
  end;
  begin
    perform public.undo_debt_payment((select id from public.debt_payments limit 1));
    raise exception 'FALHA: outra conta desfez pagamento alheio';
  exception when no_data_found then null;
  end;
end $$;

-- 7) Sem o segundo fator, nada passa
select pg_temp.login('00000000-0000-0000-0000-0000000000d1') \g /dev/null
set local request.jwt.claims = '{"aal":"aal1"}';
do $$ begin
  begin
    perform public.register_debt_payment('70000000-0000-0000-0000-000000000001', 100, false, '2026-12-10', 'manual', null, '');
    raise exception 'FALHA: abateu sem segundo fator';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.register_payroll_installment('70000000-0000-0000-0000-000000000001', 100, 5, '2026-12-10', '');
    raise exception 'FALHA: parcela do contracheque sem segundo fator';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from public.debt_payments) then
    raise exception 'FALHA: leu pagamentos sem segundo fator';
  end if;
end $$;

rollback;
\echo 'rls_pagamentos_dividas: OK'
