-- D6 (CX01): create_transfer com a mesma chave e outro pedido é recusado;
-- repetição igual ao pedido de criação devolve o mesmo id, mesmo depois de editar.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_transferencia_chave_divergente.sql
-- Transação com ROLLBACK: não deixa dados. Dados fictícios.
\set QUIET on
begin;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000d0601');
create function pg_temp.login(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, true);
$$;
grant execute on function pg_temp.login(text) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.login('00000000-0000-0000-0000-0000000d0601') \g /dev/null

insert into public.accounts (id, name, type, balance_cents) values
  ('00000000-0000-0000-0000-0000000d06a1', 'Conta A fictícia', 'corrente', 100000),
  ('00000000-0000-0000-0000-0000000d06b1', 'Conta B fictícia', 'poupanca', 0);

create temp table d6 (id uuid) on commit drop;
insert into d6 select public.create_transfer('00000000-0000-0000-0000-0000000d06a1', '00000000-0000-0000-0000-0000000d06b1',
  10001, '2026-12-20', 'Reserva fictícia', 'd6-chave-ficticia-0001');

do $$
declare v_first uuid := (select id from d6); v_again uuid; v_case text;
begin
  -- 1. repetição idêntica: mesmo id
  v_again := public.create_transfer('00000000-0000-0000-0000-0000000d06a1', '00000000-0000-0000-0000-0000000d06b1',
    10001, '2026-12-20', 'Outra descrição', 'd6-chave-ficticia-0001');
  if v_again <> v_first then raise exception 'FALHA: repetição idêntica devolveu outro id'; end if;

  -- 2. mesma chave com outro valor, data, origem ou destino: recusada
  foreach v_case in array array['valor', 'data', 'invertida'] loop
    begin
      perform public.create_transfer(
        case v_case when 'invertida' then '00000000-0000-0000-0000-0000000d06b1'::uuid else '00000000-0000-0000-0000-0000000d06a1'::uuid end,
        case v_case when 'invertida' then '00000000-0000-0000-0000-0000000d06a1'::uuid else '00000000-0000-0000-0000-0000000d06b1'::uuid end,
        case v_case when 'valor' then 20002 else 10001 end,
        case v_case when 'data' then date '2026-12-21' else date '2026-12-20' end,
        'Divergente fictícia', 'd6-chave-ficticia-0001');
      raise exception 'FALHA: pedido divergente (%) foi aceito', v_case;
    exception when unique_violation then
      if sqlerrm not like '%outra transferência%' then raise; end if;
    end;
  end loop;

  if (select count(*) from public.transactions) <> 1 then raise exception 'FALHA: divergente criou lançamento'; end if;
end $$;

-- 3. editar a transferência depois não quebra a repetição do pedido original
update public.transactions set value_cents = 15000 where id = (select id from d6);
do $$
begin
  if public.create_transfer('00000000-0000-0000-0000-0000000d06a1', '00000000-0000-0000-0000-0000000d06b1',
       10001, '2026-12-20', 'Reserva fictícia', 'd6-chave-ficticia-0001') <> (select id from d6) then
    raise exception 'FALHA: repetição do pedido original após edição não devolveu o mesmo id';
  end if;
end $$;

rollback;
\echo 'rls_transferencia_chave_divergente: OK'
