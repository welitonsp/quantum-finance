-- Testes da regra de investimento nos totais do painel (migração 0039):
-- aplicação e resgate não entram em receita nem em despesa do mês; rendimento
-- da aplicação automática continua receita; o saldo de todos os tempos (caixa)
-- continua contando a aplicação.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_totais_sem_investimento.sql
\set QUIET on
begin;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f1');

insert into public.transactions (user_id, description, value_cents, type, category, date) values
  ('00000000-0000-0000-0000-0000000000f1', 'TED 237 SALARIO',          1100000, 'entrada', 'Diversos',     '2026-10-05'),
  ('00000000-0000-0000-0000-0000000000f1', 'APLICACAO OPLONGBI',        450000, 'saida',   'Diversos',     '2026-10-06'),
  ('00000000-0000-0000-0000-0000000000f1', 'Resgate CDB',               100000, 'entrada', 'Diversos',     '2026-10-07'),
  ('00000000-0000-0000-0000-0000000000f1', 'Aplicação poupança',         20000, 'saida',   'Diversos',     '2026-10-08'),
  ('00000000-0000-0000-0000-0000000000f1', 'Corretora',                  30000, 'saida',   'Investimento', '2026-10-09'),
  ('00000000-0000-0000-0000-0000000000f1', 'REND PAGO APLIC AUT MAIS',       8, 'entrada', 'Diversos',     '2026-10-10'),
  ('00000000-0000-0000-0000-0000000000f1', 'DA CLARO CELULAR',            5400, 'saida',   'Diversos',     '2026-10-15'),
  ('00000000-0000-0000-0000-0000000000f1', 'Aplicado na loja (não é)',    1000, 'saida',   'Diversos',     '2026-10-16');

-- a função sozinha
do $$
begin
  if not public.is_investment_movement('saida', 'Diversos', 'APLICACAO OPLONGBI') then raise exception 'FALHA: aplicação'; end if;
  if not public.is_investment_movement('entrada', null, 'RES APLIC AUT MAIS') then raise exception 'FALHA: res aplic'; end if;
  if not public.is_investment_movement('saida', 'Diversos', 'Aplicações') then raise exception 'FALHA: aplicações com acento'; end if;
  if public.is_investment_movement('entrada', 'Diversos', 'REND PAGO APLIC AUT MAIS') then raise exception 'FALHA: rendimento virou movimentação'; end if;
  if public.is_investment_movement('saida', 'Diversos', 'Aplicado na loja') then raise exception 'FALHA: "aplicado" não é aplicação'; end if;
  if public.is_investment_movement('entrada', 'Investimento', 'Dividendos') then raise exception 'FALHA: entrada na categoria Investimento não é resgate'; end if;
end $$;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';

do $$
declare
  r record;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
  select * into r from public.dashboard_totals('2026-10-01', '2026-10-31');
  -- salário + rendimento; o resgate fica de fora
  if r.income_cents <> 1100008 then
    raise exception 'FALHA: receita % (esperado 1100008)', r.income_cents;
  end if;
  -- conta + "aplicado na loja"; aplicações e aporte ficam de fora
  if r.expense_cents <> 6400 then
    raise exception 'FALHA: despesa % (esperado 6400)', r.expense_cents;
  end if;
  -- caixa: 1100000 + 100000 + 8 − 450000 − 20000 − 30000 − 5400 − 1000
  if r.net_all_cents <> 693608 then
    raise exception 'FALHA: saldo de todos os tempos % (esperado 693608)', r.net_all_cents;
  end if;
end $$;

-- anon não executa a função auxiliar
reset role;
set local role anon;
do $$
begin
  perform public.is_investment_movement('saida', null, 'x');
  raise exception 'FALHA: anon executou is_investment_movement';
exception when insufficient_privilege then null;
end $$;

rollback;
\echo 'rls_totais_sem_investimento: OK'
