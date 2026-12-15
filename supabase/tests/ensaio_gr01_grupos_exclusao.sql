-- GR01 · ENSAIO (não é teste de aceite): o que delete_my_account faz hoje com
-- grupos compartilhados. Dados fictícios. Cada cenário roda dentro de uma
-- transação que termina em ROLLBACK — nada persiste.
-- Rodar em banco DESCARTÁVEL, depois de local_auth_stub.sql e das migrations:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/ensaio_gr01_grupos_exclusao.sql
-- Não conectar em produção.
--
-- Papéis (grupo G, uma despesa E de 30.000 centavos dividida em 3 cotas de 10.000):
--   A = dono do grupo (também cotista, cota quitada)
--   B = pagador da despesa (cotista, cota quitada)
--   C = cotista com 10.000 em aberto (deve a B)
--   D = membro sem nenhuma obrigação
\set QUIET on
\pset footer off

create or replace function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid::text, true),
         set_config('request.jwt.claims', json_build_object(
           'sub', uid, 'aal', 'aal2',
           'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint))
         )::text, true);
$$;

create or replace function pg_temp.seed() returns void language plpgsql as $$
begin
  insert into auth.users (id) values
    ('0000000a-0000-0000-0000-000000000000'), ('0000000b-0000-0000-0000-000000000000'),
    ('0000000c-0000-0000-0000-000000000000'), ('0000000d-0000-0000-0000-000000000000');
  insert into auth.mfa_factors (user_id, status) select id, 'verified' from auth.users
   where id::text like '0000000_-0000-0000-0000-000000000000';
  insert into public.groups (id, owner_id, name)
  values ('9000000a-0000-0000-0000-000000000000', '0000000a-0000-0000-0000-000000000000', 'Grupo fictício');
  insert into public.group_members (group_id, user_id, display_name) values
    ('9000000a-0000-0000-0000-000000000000', '0000000a-0000-0000-0000-000000000000', 'A'),
    ('9000000a-0000-0000-0000-000000000000', '0000000b-0000-0000-0000-000000000000', 'B'),
    ('9000000a-0000-0000-0000-000000000000', '0000000c-0000-0000-0000-000000000000', 'C'),
    ('9000000a-0000-0000-0000-000000000000', '0000000d-0000-0000-0000-000000000000', 'D');
  insert into public.group_expenses (id, group_id, description, total_cents, date, payer_id, payer_display_name, split_method)
  values ('9000000e-0000-0000-0000-000000000000', '9000000a-0000-0000-0000-000000000000',
          'Despesa fictícia', 30000, '2026-12-01', '0000000b-0000-0000-0000-000000000000', 'B', 'igual');
  insert into public.group_expense_shares (expense_id, user_id, display_name, amount_cents, paid) values
    ('9000000e-0000-0000-0000-000000000000', '0000000a-0000-0000-0000-000000000000', 'A', 10000, true),
    ('9000000e-0000-0000-0000-000000000000', '0000000b-0000-0000-0000-000000000000', 'B', 10000, true),
    ('9000000e-0000-0000-0000-000000000000', '0000000c-0000-0000-0000-000000000000', 'C', 10000, false);
end $$;

create temp table gr01_result (
  excluido text, grupos int, membros int, despesas int, cotas int,
  soma_cotas bigint, total_despesas bigint, aberto_para_b bigint
);

create or replace function pg_temp.scenario(label text, victim uuid) returns void language plpgsql as $$
declare r gr01_result;
begin
  begin
    perform pg_temp.seed();
    if victim is not null then
      perform pg_temp.login(victim);
      -- Mesmo caminho do app: a RPC do próprio usuário, com login recente.
      execute 'set local role authenticated';
      begin
        perform public.delete_my_account();
      exception when sqlstate 'QF409' then
        -- Depois da decisão D1: valor em aberto bloqueia a exclusão.
        label := label || ' — bloqueado';
      end;
      execute 'reset role';
    end if;
    select label,
      (select count(*) from public.groups),
      (select count(*) from public.group_members),
      (select count(*) from public.group_expenses),
      (select count(*) from public.group_expense_shares),
      (select coalesce(sum(amount_cents), 0) from public.group_expense_shares),
      (select coalesce(sum(total_cents), 0) from public.group_expenses),
      (select coalesce(sum(s.amount_cents), 0) from public.group_expense_shares s
         join public.group_expenses e on e.id = s.expense_id
        where not s.paid and e.payer_id = '0000000b-0000-0000-0000-000000000000')
    into r;
    raise exception 'rollback-cenario';
  exception when raise_exception then
    if sqlerrm <> 'rollback-cenario' then raise; end if;
  end;
  -- Os dados do cenário foram desfeitos; só o resultado fica registrado.
  insert into gr01_result select r.*;
end $$;

-- Cada chamada desfaz os próprios dados ao final (bloco com exceção = savepoint).
select pg_temp.scenario('nenhum (referência)', null);
select pg_temp.scenario('A dono', '0000000a-0000-0000-0000-000000000000');
select pg_temp.scenario('B pagador', '0000000b-0000-0000-0000-000000000000');
select pg_temp.scenario('C cotista em aberto', '0000000c-0000-0000-0000-000000000000');
select pg_temp.scenario('D membro sem obrigação', '0000000d-0000-0000-0000-000000000000');

\pset tuples_only off
\echo 'GR01 · estado do grupo depois de cada exclusão (somente esquema descartável)'
select * from gr01_result;
select count(*) as residuos_apos_rollback from auth.users
 where id::text like '0000000_-0000-0000-0000-000000000000';
