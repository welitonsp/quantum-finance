-- Quem usou o cartão: colunas validadas, conciliação e divisão levam os dados.
-- Nomes e valores fictícios.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_quem_usou_o_cartao.sql
\set QUIET on
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000c6b01');
insert into public.credit_cards (id, user_id, name, limit_cents, closing_day, due_day) values
  ('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-0000000c6b01', 'Um', 100000, 28, 5);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c6b01', true),
       set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c6b01","aal":"aal2"}', true) \g /dev/null

insert into public.transactions (id, card_id, description, value_cents, type, category, date, source, card_final, card_holder, card_channel) values
  ('00000000-0000-0000-0000-00000000cc01', '00000000-0000-0000-0000-00000000cb01', 'LOJA SOL', 1000, 'saida', 'Outros', '2026-12-10', 'pdf', '1111', 'FULANA DE TAL', 'carteira_digital'),
  ('00000000-0000-0000-0000-00000000cc02', '00000000-0000-0000-0000-00000000cb01', 'LOJA LUA', 500, 'saida', 'Outros', '2026-12-10', 'manual', null, null, null);

-- 1) valores fora do combinado são recusados
do $$
declare v text;
begin
  foreach v in array array['card_final = ''12a4''', 'card_final = ''12345''', 'card_holder = ''  ''', 'card_channel = ''pix'''] loop
    begin
      execute 'update public.transactions set ' || v || ' where id = ''00000000-0000-0000-0000-00000000cc02''';
      raise exception 'FALHA: aceitou %', v;
    exception when check_violation then null;
    end;
  end loop;
end $$;

-- 2) a divisão copia quem comprou para todas as partes
select public.split_transaction('00000000-0000-0000-0000-00000000cc01',
  '[{"value_cents":600,"category":"Lazer"},{"value_cents":400,"category":"Outros"}]') \g /dev/null
do $$ begin
  if (select count(*) from public.transactions where description = 'LOJA SOL' and card_final = '1111'
        and card_holder = 'FULANA DE TAL' and card_channel = 'carteira_digital') <> 2 then
    raise exception 'FALHA: a divisão perdeu quem comprou';
  end if;
end $$;

-- 3) a conciliação grava os dados com a origem certa
select public.update_transactions_with_origin(array['00000000-0000-0000-0000-00000000cc02']::uuid[],
  '{"card_final":"2222","card_holder":"BELTRANO","card_channel":"virtual"}', 'reconcile') \g /dev/null
do $$ begin
  if not exists (select 1 from public.transactions t join public.transaction_history h on h.transaction_id = t.id
       where t.description = 'LOJA LUA' and t.card_final = '2222' and t.card_channel = 'virtual' and t.value_cents = 500
         and h.origin = 'reconcile' and h.after ->> 'card_holder' = 'BELTRANO') then
    raise exception 'FALHA: conciliação não gravou quem comprou';
  end if;
end $$;
rollback;
\echo OK: quem usou o cartão
