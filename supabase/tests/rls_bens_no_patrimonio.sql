-- Bens no patrimônio: só o dono, com segundo fator, histórico e exclusão em cascata.
-- Dados fictícios. Termina em ROLLBACK.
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

insert into public.assets (name, kind, value_cents, valued_on, created_at)
values ('Sala fictícia', 'imovel', 20000000, '2026-12-24', '2000-01-01');
update public.assets set value_cents = 21000000 where name = 'Sala fictícia';
do $$ begin
  if exists (select 1 from public.assets where created_at < now() - interval '1 minute') then
    raise exception 'FALHA: created_at retroativo aceito';
  end if;
  if not exists (select 1 from public.planning_history
                  where table_name = 'assets' and action = 'UPDATE' and changed_fields = array['value_cents']
                    and before ->> 'value_cents' = '20000000' and after ->> 'value_cents' = '21000000') then
    raise exception 'FALHA: a troca do valor não ficou no histórico';
  end if;
  if (select count(*) from public.audit_timeline where entity = 'assets' and label = 'Sala fictícia') < 1 then
    raise exception 'FALHA: o bem não aparece na linha do tempo';
  end if;
  begin
    insert into public.assets (name, kind, value_cents, valued_on) values ('Zero', 'outro', 0, '2026-12-24');
    raise exception 'FALHA: valor zero aceito';
  exception when check_violation then null; end;
  begin
    insert into public.assets (name, kind, value_cents, valued_on) values ('Tipo', 'barco', 1, '2026-12-24');
    raise exception 'FALHA: tipo desconhecido aceito';
  exception when check_violation then null; end;
  begin
    update public.assets set user_id = '00000000-0000-0000-0000-00000000000b';
    raise exception 'FALHA: o dono do bem mudou';
  exception when insufficient_privilege then null; end;
end $$;

-- outra pessoa não lê, não altera, não apaga e não cria em nome alheio
select pg_temp.login('00000000-0000-0000-0000-00000000000b') \g /dev/null
do $$ declare n int; begin
  if exists (select 1 from public.assets) then raise exception 'FALHA: leu bem alheio'; end if;
  update public.assets set value_cents = 1; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHA: alterou bem alheio'; end if;
  delete from public.assets; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHA: apagou bem alheio'; end if;
  begin
    insert into public.assets (user_id, name, kind, value_cents, valued_on)
    values ('00000000-0000-0000-0000-00000000000a', 'X', 'outro', 1, '2026-12-24');
    raise exception 'FALHA: criou bem em nome alheio';
  exception when insufficient_privilege then null; end;
end $$;

-- sem o segundo fator, nada
select pg_temp.login('00000000-0000-0000-0000-00000000000a') \g /dev/null
set local request.jwt.claims = '{"aal":"aal1"}';
do $$ begin
  if exists (select 1 from public.assets) then raise exception 'FALHA: leu bem sem segundo fator'; end if;
end $$;

set local role anon;
do $$ begin
  perform 1 from public.assets;
  raise exception 'FALHA: anon leu bens';
exception when insufficient_privilege then null; end $$;

-- excluir a conta leva os bens junto
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  if exists (select 1 from public.assets) then raise exception 'FALHA: bem sobrou depois de excluir a conta'; end if;
end $$;
rollback;
\echo 'OK: bens no patrimônio'
