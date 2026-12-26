-- Testes do grupo da categoria (dados sintéticos).
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_grupos_de_categoria.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a7'),
  ('00000000-0000-0000-0000-0000000000a8');

create function pg_temp.login(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, true);
$$;
grant execute on function pg_temp.login(text) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';

select pg_temp.login('00000000-0000-0000-0000-0000000000a8') \g /dev/null
insert into public.categories (id, name, normalized_name, type, color, group_key) values
  ('7a000000-0000-0000-0000-0000000000f1', 'Academia', 'academia', 'saida', '#64748b', 'saude');

select pg_temp.login('00000000-0000-0000-0000-0000000000a7') \g /dev/null
-- Cria com grupo e troca o grupo depois.
insert into public.categories (id, name, normalized_name, type, color, group_key) values
  ('7a000000-0000-0000-0000-000000000001', 'Academia', 'academia', 'saida', '#64748b', 'saude');
update public.categories set group_key = 'lazer' where id = '7a000000-0000-0000-0000-000000000001';
do $$ begin
  if (select group_key from public.categories where id = '7a000000-0000-0000-0000-000000000001') is distinct from 'lazer' then
    raise exception 'o grupo não foi trocado';
  end if;
end $$;

-- Sem grupo continua valendo.
insert into public.categories (name, normalized_name, type, color) values ('Sem grupo', 'sem grupo', 'saida', '#64748b');

-- Chave fora do formato é recusada.
do $$ begin
  begin
    insert into public.categories (name, normalized_name, type, color, group_key)
      values ('Errada', 'errada', 'saida', '#64748b', 'Casa; drop table x');
    raise exception 'aceitou chave fora do formato';
  exception when check_violation then null;
  end;
end $$;

-- A outra conta não vê nem muda o grupo de quem não é ela.
update public.categories set group_key = 'outros' where id = '7a000000-0000-0000-0000-0000000000f1';
select pg_temp.login('00000000-0000-0000-0000-0000000000a8') \g /dev/null
do $$ begin
  if (select group_key from public.categories where id = '7a000000-0000-0000-0000-0000000000f1') is distinct from 'saude' then
    raise exception 'outra conta mudou o grupo';
  end if;
end $$;

rollback;
