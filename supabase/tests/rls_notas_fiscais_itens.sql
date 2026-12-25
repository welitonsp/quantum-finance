-- Notas fiscais guardadas: soma conferida, nota repetida recusada, documento
-- imutável, isolamento por dono, MFA, restauração e nenhum lançamento criado.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_notas_fiscais_itens.sql
\set QUIET on
begin;
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-0000000000f2');
create function pg_temp.nota(p_chave text, p_itens jsonb, p_produtos bigint) returns void language sql as $$
  insert into public.nfce_notas (chave_acesso, emitente, emitente_cnpj, emitido_em, origem, produtos_cents, desconto_cents, acrescimo_cents, total_cents, itens)
  values (p_chave, 'LOJA FICTICIA', '11222333000181', '2026-12-01', 'xml', p_produtos, 100, 0, greatest(p_produtos - 100, 1), p_itens);
$$;
grant execute on function pg_temp.nota(text, jsonb, bigint) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true) \g /dev/null

do $$
declare
  v_ok constant jsonb := '[{"descricao":"ARROZ","codigo":"1","ean":"7891234567895","ncm":"10063021","unidade":"UN","quantidade":"2.0000","valor_unitario":"21.45","bruto_cents":4290,"desconto_cents":100,"acrescimo_cents":0,"aproximado_cents":500,"ibs_cents":4,"cbs_cents":38},
                           {"descricao":"TOMATE","codigo":null,"ean":null,"unidade":"KG","quantidade":"0.748","valor_unitario":null,"bruto_cents":672,"desconto_cents":0,"acrescimo_cents":0}]';
  v_base constant jsonb := '{"descricao":"A","bruto_cents":100,"desconto_cents":0,"acrescimo_cents":0}';
  v_mau jsonb;
  v_chave text;
  n int;
begin
  perform pg_temp.nota(repeat('1', 44), v_ok, 4962);
  if (select created_at from public.nfce_notas) < now() - interval '1 minute' then raise exception 'FALHA: data do servidor'; end if;
  if exists (select 1 from public.transactions) then raise exception 'FALHA: a nota criou lançamento'; end if;

  begin
    perform pg_temp.nota(repeat('1', 44), v_ok, 4962);
    raise exception 'FALHA: nota repetida aceita';
  exception when unique_violation then null; end;

  begin
    perform pg_temp.nota(repeat('2', 44), v_ok, 4961);
    raise exception 'FALHA: soma dos itens divergente aceita';
  exception when check_violation then null; end;

  foreach v_mau in array array[
    '[]'::jsonb, '{}'::jsonb, '[1]'::jsonb, 'null'::jsonb,
    jsonb_build_array(v_base - 'desconto_cents'),
    jsonb_build_array(v_base || '{"descricao":"  "}'),
    jsonb_build_array(v_base || '{"bruto_cents":"100"}'),
    jsonb_build_array(v_base || '{"bruto_cents":100.5}'),
    jsonb_build_array(v_base || '{"bruto_cents":null}'),
    jsonb_build_array(v_base || '{"desconto_cents":101}'),
    jsonb_build_array(v_base || '{"acrescimo_cents":-1}'),
    jsonb_build_array(v_base || '{"ean":"SEM GTIN"}'),
    jsonb_build_array(v_base || '{"quantidade":"1,5"}'),
    jsonb_build_array(v_base || '{"ibs_cents":"4"}'),
    jsonb_build_array(v_base || '{"cpf_do_comprador":"00000000000"}')
  ] loop
    begin
      perform pg_temp.nota(repeat('3', 44), v_mau, 100);
      raise exception 'FALHA: itens inválidos aceitos: %', v_mau;
    exception when check_violation then null; end;
  end loop;

  -- limite de itens
  begin
    perform pg_temp.nota(repeat('4', 44), (select jsonb_agg(v_base) from generate_series(1, 991)), 99100);
    raise exception 'FALHA: 991 itens aceitos';
  exception when check_violation then null; end;
  perform pg_temp.nota(repeat('4', 44), (select jsonb_agg(v_base) from generate_series(1, 990)), 99000);

  begin
    update public.nfce_notas set total_cents = 1;
    raise exception 'FALHA: nota alterada';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.nfce_notas (user_id, chave_acesso, emitente, emitente_cnpj, emitido_em, origem, produtos_cents, total_cents, itens)
    values ('00000000-0000-0000-0000-0000000000f2', repeat('5', 44), 'L', '11222333000181', '2026-12-01', 'xml', 100, 100, jsonb_build_array(v_base));
    raise exception 'FALHA: gravou em nome de outra pessoa';
  exception when insufficient_privilege then null; end;

  -- Cópia: apagar, repor e repetir sem duplicar.
  select jsonb_agg(to_jsonb(x)) into v_mau from public.nfce_notas x where chave_acesso = repeat('1', 44);
  delete from public.nfce_notas where chave_acesso = repeat('1', 44);
  if public.restore_copy_rows('nfce_notas', v_mau) <> 1 or public.restore_copy_rows('nfce_notas', v_mau) <> 0 then
    raise exception 'FALHA: restauração da nota';
  end if;
  if (select itens from public.nfce_notas where chave_acesso = repeat('1', 44)) <> v_ok then
    raise exception 'FALHA: itens mudaram na restauração';
  end if;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
  select count(*) into n from public.nfce_notas;
  if n <> 0 then raise exception 'FALHA: leu nota alheia'; end if;
  delete from public.nfce_notas;
  perform pg_temp.nota(repeat('1', 44), v_ok, 4962);

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
  select count(*) into n from public.nfce_notas;
  if n <> 2 then raise exception 'FALHA: nota apagada por outra pessoa'; end if;
end $$;

reset role;
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000f1', 'verified');
set local role authenticated;
set local request.jwt.claims = '{"aal":"aal1"}';
do $$
begin
  if exists (select 1 from public.nfce_notas) then raise exception 'FALHA: leu sem o autenticador'; end if;
end $$;

reset role;
set local role anon;
do $$
begin
  perform count(*) from public.nfce_notas;
  raise exception 'FALHA: visitante leu notas';
exception when insufficient_privilege then null;
end $$;
rollback;
