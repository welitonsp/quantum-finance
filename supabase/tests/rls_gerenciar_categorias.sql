-- Testes de rename_category / delete_category (dados sintéticos).
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_gerenciar_categorias.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-0000000000e2');

create function pg_temp.login(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, true);
$$;
grant execute on function pg_temp.login(text) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';

-- Usuário 2 tem uma categoria com o mesmo nome: não pode ser tocada.
select pg_temp.login('00000000-0000-0000-0000-0000000000e2') \g /dev/null
insert into public.categories (id, name, normalized_name, type, color) values
  ('60000000-0000-0000-0000-0000000000f1', 'Mercado', 'mercado', 'saida', '#64748b');
insert into public.transactions (id, description, value_cents, type, category, date) values
  ('60000000-0000-0000-0000-0000000000f2', 'Feira teste', 1000, 'saida', 'Mercado', '2026-11-10');

select pg_temp.login('00000000-0000-0000-0000-0000000000e1') \g /dev/null
insert into public.categories (id, name, normalized_name, type, color, is_default) values
  ('60000000-0000-0000-0000-000000000001', 'Mercado', 'mercado', 'saida', '#64748b', false),
  ('60000000-0000-0000-0000-000000000002', 'Padaria', 'padaria', 'saida', '#64748b', false),
  ('60000000-0000-0000-0000-000000000003', 'Sistema', 'sistema', 'ambos', '#64748b', true);
insert into public.transactions (id, description, value_cents, type, category, date) values
  ('60000000-0000-0000-0000-000000000011', 'Compra A', 2500, 'saida', 'Mercado', '2026-11-10'),
  ('60000000-0000-0000-0000-000000000012', 'Compra B', 4000, 'saida', 'Mercado', '2026-11-11'),
  ('60000000-0000-0000-0000-000000000013', 'Pão', 900, 'saida', 'Padaria', '2026-11-12');
insert into public.category_rules (keyword, category) values ('feira', 'Mercado');
insert into public.recurring_tasks (description, value_cents, category, due_day) values ('Cesta', 10000, 'Mercado', 5);
insert into public.budgets (category, target_cents, month) values
  ('Mercado', 50000, '2026-11'), ('Mercado', 50000, '2026-12'),
  ('Padaria', 9000, '2026-12');

-- Renomear: categoria + lançamentos + regra + recorrente + orçamentos
do $$ declare r jsonb; begin
  r := public.rename_category('60000000-0000-0000-0000-000000000001', '  Supermercado  ', 'supermercado');
  if (r->>'transactions')::int <> 2 then raise exception 'FALHA: renomear moveu % lançamentos', r->>'transactions'; end if;
  if (select name from public.categories where id = '60000000-0000-0000-0000-000000000001') <> 'Supermercado' then
    raise exception 'FALHA: nome da categoria não mudou';
  end if;
  if exists (select 1 from public.transactions where category = 'Mercado') then
    raise exception 'FALHA: lançamento ficou com o nome antigo';
  end if;
  if (select category from public.category_rules where keyword = 'feira') <> 'Supermercado'
     or (select category from public.recurring_tasks where description = 'Cesta') <> 'Supermercado'
     or (select count(*) from public.budgets where category = 'Supermercado') <> 2 then
    raise exception 'FALHA: regra, recorrente ou orçamento não acompanhou';
  end if;
  if (select count(*) from public.transaction_history where action = 'BULK_UPDATE' and origin = 'bulk'
        and changed_fields = array['category']) <> 2 then
    raise exception 'FALHA: histórico do renomear sem origem bulk';
  end if;
end $$;

-- Renomear para um nome que já existe: recusa e não muda nada
do $$ begin
  begin
    perform public.rename_category('60000000-0000-0000-0000-000000000001', 'Padaria', 'padaria');
    raise exception 'FALHA: aceitou nome repetido';
  exception when unique_violation then null;
  end;
  if (select count(*) from public.transactions where category = 'Supermercado') <> 2 then
    raise exception 'FALHA: recusa deixou alteração parcial';
  end if;
end $$;

-- Excluir com mover: desativa (não apaga) e move tudo; orçamento em conflito fica
do $$ declare r jsonb; begin
  r := public.delete_category('60000000-0000-0000-0000-000000000002', 'Supermercado');
  if (r->>'transactions')::int <> 1 then raise exception 'FALHA: excluir moveu % lançamentos', r->>'transactions'; end if;
  if (select is_active from public.categories where id = '60000000-0000-0000-0000-000000000002') then
    raise exception 'FALHA: categoria excluída continua ativa';
  end if;
  if (select count(*) from public.transactions where user_id = auth.uid()) <> 3 then
    raise exception 'FALHA: algum lançamento sumiu';
  end if;
  if (select category from public.transactions where id = '60000000-0000-0000-0000-000000000013') <> 'Supermercado' then
    raise exception 'FALHA: lançamento não foi movido';
  end if;
  if (select count(*) from public.budgets where category = 'Padaria' and month = '2026-12') <> 1 then
    raise exception 'FALHA: orçamento em conflito deveria ficar intacto';
  end if;
end $$;

-- Recusas: categoria padrão, de outro usuário, já excluída, destino igual, sem MFA
do $$ begin
  begin
    perform public.rename_category('60000000-0000-0000-0000-000000000003', 'Outro', 'outro');
    raise exception 'FALHA: renomeou categoria padrão';
  exception when no_data_found then null;
  end;
  begin
    perform public.delete_category('60000000-0000-0000-0000-0000000000f1', 'Supermercado');
    raise exception 'FALHA: excluiu categoria de outro usuário';
  exception when no_data_found then null;
  end;
  begin
    perform public.delete_category('60000000-0000-0000-0000-000000000002', 'Supermercado');
    raise exception 'FALHA: excluiu duas vezes';
  exception when no_data_found then null;
  end;
  begin
    perform public.delete_category('60000000-0000-0000-0000-000000000001', 'Supermercado');
    raise exception 'FALHA: aceitou destino igual à origem';
  exception when invalid_parameter_value then null;
  end;
end $$;

set local request.jwt.claims = '{"aal":"aal1"}';
do $$ begin
  begin
    perform public.delete_category('60000000-0000-0000-0000-000000000001', 'Diversos');
    raise exception 'FALHA: aceitou sessão sem MFA';
  exception when insufficient_privilege then null;
  end;
end $$;
set local request.jwt.claims = '{"aal":"aal2"}';

-- Usuário 2 continua intacto
select pg_temp.login('00000000-0000-0000-0000-0000000000e2') \g /dev/null
do $$ begin
  if (select category from public.transactions where id = '60000000-0000-0000-0000-0000000000f2') <> 'Mercado'
     or (select name from public.categories where id = '60000000-0000-0000-0000-0000000000f1') <> 'Mercado' then
    raise exception 'FALHA: dados de outro usuário mudaram';
  end if;
end $$;

-- anon não executa
reset role;
set local role anon;
do $$ begin
  begin
    perform public.delete_category('60000000-0000-0000-0000-000000000001', 'Diversos');
    raise exception 'FALHA: anon executou';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
\echo 'rls_gerenciar_categorias: OK'
