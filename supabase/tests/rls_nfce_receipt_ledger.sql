\set QUIET on
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000b1'), ('00000000-0000-0000-0000-0000000000b2');
set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';
do $$
declare
  h jsonb := '{"chave_acesso":"52260711222333000181650010000001231123456780","emitente":"LOJA FICTICIA","emitente_cnpj":"11222333000181","emitido_em":"2026-07-04","source":"html","total_cents":4500,"soma_itens_cents":5000,"valor_bruto_cents":5000,"desconto_cents":500,"aproximado_cents":123,"ibs_cents":null,"cbs_cents":null}';
  i jsonb := '[{"description":"ARROZ TIPO 1 C 5KG","code":"001","ean":null,"unit":"UN","quantity":"1","unit_price":"30,00","total_cents":3000,"discount_cents":null},{"description":"ARROZ TIPO 1 D 5KG","code":"002","ean":null,"unit":"UN","quantity":"1","unit_price":"20,00","total_cents":2000,"discount_cents":null}]';
  s1 jsonb := '[{"line_no":1,"quantity":"1","unit":"un","price_cents":3000}]';
  s2 jsonb := '[{"line_no":2,"quantity":"1","unit":"un","price_cents":2000}]';
  x jsonb;
  h2 jsonb;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',true);
  x := public.record_nfce_receipt(h,i,s1);
  if x <> '{"status":"imported","added":1,"skipped":0}'::jsonb then raise exception 'FALHA primeira importação: %', x; end if;
  if (select count(*) from public.nfce_receipt_ledger) <> 1 or
     (select count(*) from public.nfce_receipt_ledger_items) <> 2 or
     (select total_cents from public.nfce_receipt_ledger) <> 4500 or
     (select count(*) from public.price_observations) <> 1 or
     (select count(*) from public.nfce_tributos) <> 1 then raise exception 'FALHA integridade da nota'; end if;
  x := public.record_nfce_receipt(h,i,s1);
  if x <> '{"status":"already_imported","added":0,"skipped":1}'::jsonb then raise exception 'FALHA duplicidade: %', x; end if;
  x := public.record_nfce_receipt(h,i,s1||s2);
  if x <> '{"status":"imported","added":1,"skipped":1}'::jsonb or
     (select count(*) from public.price_observations) <> 2 then raise exception 'FALHA complemento idempotente: %',x; end if;
  if (select count(*) from public.nfce_tributos) <> 1 then raise exception 'FALHA tributos duplicados'; end if;

  x := public.record_nfce_receipt(jsonb_set(h,'{total_cents}','4501'),i,s1);
  if x->>'status' <> 'conflict' then raise exception 'FALHA aceitou nota alterada'; end if;
  begin
    perform public.record_nfce_receipt(jsonb_set(h,'{soma_itens_cents}','4999'),i,s1);
    raise exception 'FALHA aceitou soma incompleta';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.record_nfce_receipt(h,i,s1||s1);
    raise exception 'FALHA aceitou linha duplicada no pedido';
  exception when invalid_parameter_value then null; end;

  -- A falha do segundo preço não pode deixar a nota, primeiro item nem tributos.
  h2 := jsonb_set(h,'{chave_acesso}','"52260711222333000181650010000001241123456787"');
  begin
    perform public.record_nfce_receipt(h2,i,s1||'[{"line_no":2,"quantity":"0","unit":"un","price_cents":2000}]'::jsonb);
    raise exception 'FALHA aceitou preço inválido';
  exception when check_violation then null; end;
  if (select count(*) from public.nfce_receipt_ledger) <> 1 or
     (select count(*) from public.price_observations) <> 2 or
     (select count(*) from public.nfce_tributos) <> 1 then raise exception 'FALHA rollback atômico'; end if;

  -- Uma nota com tributos pré-ledger não demonstra que seus preços foram registrados.
  insert into public.nfce_tributos (chave_acesso, emitente, emitido_em, total_cents, aproximado_cents)
    values (h2->>'chave_acesso','LOJA LEGADA','2026-07-04',4500,123);
  x := public.record_nfce_receipt(h2,i,s1);
  if x->>'status' <> 'legacy_review' or (select count(*) from public.price_observations) <> 2 then
    raise exception 'FALHA duplicou nota legada'; end if;

  begin
    delete from public.nfce_receipt_ledger_items;
    raise exception 'FALHA cliente alterou ledger';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',true);
  if (select count(*) from public.nfce_receipt_ledger) <> 0 or
     (select count(*) from public.nfce_receipt_ledger_items) <> 0 then raise exception 'FALHA isolamento do ledger'; end if;
  x := public.record_nfce_receipt(h,i,s1);
  if x->>'status' <> 'imported' or (select count(*) from public.price_observations) <> 1 then
    raise exception 'FALHA chave não pessoal'; end if;
  perform set_config('request.jwt.claims','{"aal":"aal1"}',true);
  begin
    perform public.record_nfce_receipt(h,i,s2);
    raise exception 'FALHA gravação sem MFA';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.nfce_receipt_ledger) <> 0 then raise exception 'FALHA leitura sem MFA'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
  perform public.record_nfce_receipt('{}','[]','[]');
  raise exception 'FALHA chamada anônima';
exception when insufficient_privilege then null;
end $$;
rollback;
\echo 'rls_nfce_receipt_ledger: OK'
