-- Preços da nota em lote: resposta por item, repetição sem duplicar, limite por hora e dono.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_precos_em_lote.sql
\set QUIET on
begin;
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a7'), ('00000000-0000-0000-0000-0000000000a8'),
  ('00000000-0000-0000-0000-0000000000a9');
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000a9', 'verified');

create function pg_temp.login(p_uid uuid, p_aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
create function pg_temp.preco(p_id uuid, p_nome text, p_cents bigint default 500, p_qtd text default '1') returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'product_name', p_nome, 'store', 'Mercado Ficticio',
    'unit_price_cents', p_cents, 'quantity', p_qtd, 'unit', 'un', 'observed_at', '2026-12-10');
$$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

do $$
declare
  a uuid := '70000000-0000-0000-0000-000000000001';
  b uuid := '70000000-0000-0000-0000-000000000002';
  c uuid := '70000000-0000-0000-0000-000000000003';
  lote jsonb;
  r jsonb;
begin
  perform pg_temp.login('00000000-0000-0000-0000-0000000000a7');
  -- o inválido fica de fora sem derrubar os outros; dois itens iguais são dois preços
  lote := jsonb_build_array(pg_temp.preco(a, 'arroz', 500, '1,2345'), pg_temp.preco(c, 'zerado', 0), pg_temp.preco(b, 'arroz'));
  r := public.record_price_observations(lote);
  if r <> '["gravado","invalido","gravado"]' then raise exception 'FALHA: resposta por item %', r; end if;
  if (select quantity from public.price_observations where id = a) <> '1.235' then raise exception 'FALHA: quantidade'; end if;
  -- repetir a mesma tentativa não duplica
  r := public.record_price_observations(lote);
  if r <> '["ja_gravado","invalido","ja_gravado"]' then raise exception 'FALHA: repetição %', r; end if;
  if (select count(*) from public.price_observations) <> 2 then raise exception 'FALHA: duplicou'; end if;

  -- valores que nem são número, data ou id
  r := public.record_price_observations(jsonb_build_array(
    pg_temp.preco(c, 'x') || '{"unit_price_cents":"abc"}', pg_temp.preco(c, 'x') || '{"observed_at":"ontem"}',
    pg_temp.preco(c, 'x') || '{"id":"nada"}', pg_temp.preco(c, 'x') - 'id', pg_temp.preco(c, 'x') - 'store', '"texto"'));
  if r <> '["invalido","invalido","invalido","invalido","invalido","invalido"]' then raise exception 'FALHA: inválidos %', r; end if;

  -- o que cabe no limite entra, o resto espera; repetido não gasta vaga
  select jsonb_build_array(pg_temp.preco(a, 'arroz')) || jsonb_agg(pg_temp.preco(gen_random_uuid(), 'item ' || i) order by i)
    into lote from generate_series(1, 240) i;
  r := public.record_price_observations(lote);
  if (select count(*) from jsonb_array_elements_text(r) s where s = 'gravado') <> 238
    or r->>0 <> 'ja_gravado' or r->>238 <> 'gravado' or r->>239 <> 'limite' or r->>240 <> 'limite' then
    raise exception 'FALHA: limite por hora';
  end if;
  begin
    perform public.record_price_observation('avulso', 'Loja', 100, '1', 'un', '2026-12-10');
    raise exception 'FALHA: a gravação avulsa furou o limite';
  exception when sqlstate '53400' then null;
  end;

  -- lote vazio, grande demais ou que não é lista
  foreach lote in array array['[]'::jsonb, '{}'::jsonb, null, (select jsonb_agg(i) from generate_series(1, 991) i)] loop
    begin
      perform public.record_price_observations(lote);
      raise exception 'FALHA: lote inválido aceito';
    exception when invalid_parameter_value then null;
    end;
  end loop;

  -- outra pessoa não vê nem aproveita o id de alguém
  perform pg_temp.login('00000000-0000-0000-0000-0000000000a8');
  r := public.record_price_observations(jsonb_build_array(pg_temp.preco(a, 'copia')));
  if r <> '["invalido"]' or exists (select 1 from public.price_observations) then raise exception 'FALHA: dono %', r; end if;

  -- sem o autenticador não grava
  perform pg_temp.login('00000000-0000-0000-0000-0000000000a9', 'aal1');
  begin
    perform public.record_price_observations(jsonb_build_array(pg_temp.preco(c, 'x')));
    raise exception 'FALHA: gravou sem autenticador';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin
  if has_function_privilege('anon', 'public.record_price_observations(jsonb)', 'execute') then
    raise exception 'FALHA: visitante pode gravar preço';
  end if;
end $$;
rollback;
