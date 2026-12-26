-- Levar a sobra do orçamento: começa desligado, só o dono liga e fica no histórico.
-- Termina em ROLLBACK.
\set QUIET on
begin;
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-00000000000b');
create function pg_temp.login(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, true);
$$;
grant execute on function pg_temp.login(text) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.login('00000000-0000-0000-0000-00000000000a') \g /dev/null
insert into public.budgets (category, target_cents, month) values ('Lazer', 50000, '2026-12');
do $$ begin
  if (select carry_over from public.budgets where category = 'Lazer') then
    raise exception 'FALHA: limite novo já nasceu levando a sobra';
  end if;
end $$;

-- outra pessoa não liga a opção no limite alheio
select pg_temp.login('00000000-0000-0000-0000-00000000000b') \g /dev/null
update public.budgets set carry_over = true;
select pg_temp.login('00000000-0000-0000-0000-00000000000a') \g /dev/null
do $$ begin
  if (select carry_over from public.budgets where category = 'Lazer') then
    raise exception 'FALHA: outra pessoa ligou a sobra';
  end if;
end $$;

update public.budgets set carry_over = true where category = 'Lazer';
do $$ begin
  if not (select carry_over from public.budgets where category = 'Lazer') then
    raise exception 'FALHA: o dono não conseguiu ligar a sobra';
  end if;
  if not exists (select 1 from public.planning_history
                  where table_name = 'budgets' and action = 'UPDATE' and changed_fields = array['carry_over']) then
    raise exception 'FALHA: ligar a sobra não ficou no histórico';
  end if;
end $$;
rollback;
\echo 'OK: levar a sobra do orçamento'
