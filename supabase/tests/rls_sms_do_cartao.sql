-- Caixa de entrada dos SMS do cartão: chave única e cancelável, texto coberto,
-- limites e isolamento entre pessoas. Textos fictícios, sem formato de banco.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_sms_do_cartao.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000c5a01'), ('00000000-0000-0000-0000-0000000c5a02');
create temp table chave (nome text primary key, valor text);
grant all on chave to anon, authenticated;

create function pg_temp.login(u text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true),
         set_config('request.jwt.claims', json_build_object('sub', u, 'aal', aal)::text, true);
$$;
create function pg_temp.recusa(p_key text, p_text text, p_code text) returns void language plpgsql as $$
begin
  perform public.receive_card_sms(p_key, p_text);
  raise exception 'FALHA: aceitou o que devia recusar (%)', p_code;
exception when others then
  if sqlstate <> p_code then raise; end if;
end $$;
grant execute on function pg_temp.login(text, text), pg_temp.recusa(text, text, text) to anon, authenticated;

-- 1) criar a chave exige login e segundo fator -------------------------------
set local role anon;
do $$ begin
  perform public.create_card_sms_key();
  raise exception 'FALHA: anon criou chave';
exception when insufficient_privilege then null; end $$;
reset role;
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-0000000c5a01', 'aal1') \g /dev/null
do $$ begin
  perform public.create_card_sms_key();
  raise exception 'FALHA: criou chave sem segundo fator';
exception when insufficient_privilege then null; end $$;
select pg_temp.login('00000000-0000-0000-0000-0000000c5a01') \g /dev/null
insert into chave values ('um', public.create_card_sms_key());
do $$ begin
  if (select valor from chave where nome = 'um') !~ '^qf_[0-9a-f]{64}$' then raise exception 'FALHA: formato da chave'; end if;
  if exists (select 1 from public.card_sms_keys k, chave c where k.key_hash = c.valor) then raise exception 'FALHA: chave gravada aberta'; end if;
end $$;

-- 2) entrega sem login, só com a chave ----------------------------------------
reset role;
select pg_temp.login('') \g /dev/null
set local role anon;
do $$
declare k text := (select valor from chave where nome = 'um');
begin
  if public.receive_card_sms(k, E'  Compra teste 12345,67 codigo 987654 final 1234 tel 08001234567\n') <> 'SMS recebido' then raise exception 'FALHA: não recebeu'; end if;
  if public.receive_card_sms(k, 'Compra teste 12345,67 codigo 987654 final 1234 tel 08001234567') <> 'SMS já recebido' then raise exception 'FALHA: repetiu'; end if;
  perform pg_temp.recusa('qf_errada', 'texto', '42501');
  perform pg_temp.recusa(null, 'texto', '42501');
  perform pg_temp.recusa(k, '   ', '22023');
  perform pg_temp.recusa(k, null, '22023');
  perform pg_temp.recusa(k, repeat('x', 2001), '22023');
end $$;
do $$ begin
  perform 1 from public.card_sms_inbox;
  raise exception 'FALHA: anon leu os SMS';
exception when insufficient_privilege then null; end $$;
-- a porta da API só abre para esta função, e só sem login
do $$
declare p text;
begin
  perform set_config('request.path', '/rpc/receive_card_sms', true);
  perform public.api_pre_request();
  foreach p in array array['/rpc/create_card_sms_key', '/rpc/receive_card_sms2', '/rpc/dashboard_totals'] loop
    perform set_config('request.path', p, true);
    begin
      perform public.api_pre_request();
      raise exception 'FALHA: % passou sem login', p;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;
reset role;
do $$ begin
  if (select body from public.card_sms_inbox) is distinct from 'Compra teste 12345,67 codigo ••••• final 1234 tel •••••' then
    raise exception 'FALHA: texto gravado: %', (select body from public.card_sms_inbox);
  end if;
  if (select last_used_at from public.card_sms_keys) is null then raise exception 'FALHA: uso não registrado'; end if;
  if exists (select 1 from public.transactions where user_id = '00000000-0000-0000-0000-0000000c5a01') then raise exception 'FALHA: virou lançamento'; end if;
end $$;

-- 3) cada pessoa só vê o seu; ninguém grava direto ----------------------------
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-0000000c5a02') \g /dev/null
do $$ declare n int; begin
  if exists (select 1 from public.card_sms_inbox) or exists (select 1 from public.card_sms_keys) then raise exception 'FALHA: leu de outra pessoa'; end if;
  delete from public.card_sms_inbox; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHA: apagou de outra pessoa'; end if;
  begin
    insert into public.card_sms_inbox (user_id, body) values ('00000000-0000-0000-0000-0000000c5a02', 'x');
    raise exception 'FALHA: gravou direto';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.login('00000000-0000-0000-0000-0000000c5a01', 'aal1') \g /dev/null
do $$ begin
  if exists (select 1 from public.card_sms_inbox) then raise exception 'FALHA: leu sem segundo fator'; end if;
end $$;

-- 4) trocar ou apagar a chave cancela a anterior ------------------------------
select pg_temp.login('00000000-0000-0000-0000-0000000c5a01') \g /dev/null
insert into chave values ('dois', public.create_card_sms_key());
select pg_temp.recusa((select valor from chave where nome = 'um'), 'texto', '42501') \g /dev/null
select public.receive_card_sms((select valor from chave where nome = 'dois'), 'outro texto') \g /dev/null
delete from public.card_sms_keys;
select pg_temp.recusa((select valor from chave where nome = 'dois'), 'texto', '42501') \g /dev/null
do $$ begin
  if (select count(*) from public.card_sms_inbox) <> 2 then raise exception 'FALHA: cancelar a chave mexeu nos SMS'; end if;
end $$;

-- 5) limite diário e conta retirada da lista ----------------------------------
insert into chave values ('tres', public.create_card_sms_key());
do $$
declare k text := (select valor from chave where nome = 'tres');
begin
  for i in 1..198 loop perform public.receive_card_sms(k, 'texto ' || i); end loop;
  perform pg_temp.recusa(k, 'passou do limite', '54000');
end $$;
reset role;
delete from public.app_allowed_users where user_id = '00000000-0000-0000-0000-0000000c5a01';
select pg_temp.recusa((select valor from chave where nome = 'tres'), 'texto', '42501') \g /dev/null

-- 6) excluir a conta leva tudo --------------------------------------------------
delete from auth.users where id = '00000000-0000-0000-0000-0000000c5a01';
do $$ begin
  if exists (select 1 from public.card_sms_inbox) or exists (select 1 from public.card_sms_keys) then raise exception 'FALHA: sobrou dado da conta'; end if;
end $$;
rollback;
