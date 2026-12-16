-- Dados fictícios; não usa usuários, documentos nem serviços reais.
begin;
-- Somente esta transação fictícia exercita gravação habilitada.
update public.payroll_write_control set enabled = true where singleton;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000009641'),('00000000-0000-0000-0000-000000009642');
insert into public.payroll_sources (user_id,label) values ('00000000-0000-0000-0000-000000009641','Fonte sintética');
insert into public.payroll_portability_versions (user_id,version)
values ('00000000-0000-0000-0000-000000009641','00000000-0000-4000-8000-000000009641');
insert into public.payroll_monthly_records
  (user_id,source_id,competence,revision,normalized_sha256,gross_cents,withheld_cents,net_cents)
select s.user_id,s.id,date '2038-01-01' + (i || ' months')::interval,1,sha256(convert_to(i::text,'UTF8')),1000,0,1000
  from public.payroll_sources s cross join generate_series(0,16) i
 where s.user_id = '00000000-0000-0000-0000-000000009641';
insert into public.payroll_rubric_entries (user_id,record_id,line_no,nature,code,label,amount_cents)
select h.user_id,h.id,i,'earning','FAKE','Rubrica sintética',1
  from public.payroll_monthly_records h
 cross join lateral generate_series(1,case when h.competence = date '2039-05-01' then 1 else 1000 end) i
 where h.user_id = '00000000-0000-0000-0000-000000009641';
set local role authenticated;
do $$
declare u uuid := '00000000-0000-0000-0000-000000009641';
declare other_uid uuid := '00000000-0000-0000-0000-000000009642';
declare manifest jsonb;
declare v uuid;
declare prev_id uuid;
declare prev_line int;
declare row_id uuid;
declare row_line int;
declare batch jsonb;
declare elem jsonb;
declare total int := 0;
declare pages int := 0;
begin
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims','{"aal":"aal1"}',true);
  begin
    perform public.payroll_copy_manifest(u);
    raise exception 'AAL1 leu o manifesto';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims','{"aal":"aal2"}',true);
  manifest := public.payroll_copy_manifest(u);
  v := (manifest->>'copy_version')::uuid;
  if manifest->'counts' is distinct from '{"payroll_sources":1,"payroll_monthly_records":17,"payroll_rubric_entries":16001}'::jsonb then
    raise exception 'Contagem incompleta: %',manifest;
  end if;
  if jsonb_array_length(public.payroll_copy_page(u,v,'payroll_sources')->'rows') <> 1
     or jsonb_array_length(public.payroll_copy_page(u,v,'payroll_monthly_records')->'rows') <> 17 then
    raise exception 'Coleções de fontes/folhas incompletas';
  end if;
  if (public.payroll_copy_page(u,v,'payroll_monthly_records')->'rows'->0) ? 'normalized_sha256' then
    raise exception 'Metadado privado no arquivo';
  end if;
  loop
    batch := public.payroll_copy_page(u,v,'payroll_rubric_entries',prev_id,prev_line)->'rows';
    exit when jsonb_array_length(batch) = 0;
    pages := pages + 1;
    if pages > 34 or jsonb_array_length(batch) > 500 then raise exception 'Cursor não progride'; end if;
    for elem in select value from jsonb_array_elements(batch) loop
      row_id := (elem->>'record_id')::uuid;
      row_line := (elem->>'line_no')::int;
      if (row_id,row_line) <= (prev_id,prev_line) or elem ? 'user_id' then raise exception 'Ordem ou privacidade inválida'; end if;
      prev_id := row_id; prev_line := row_line; total := total + 1;
    end loop;
  end loop;
  if pages <> 33 or total <> 16001 then raise exception 'Exportação truncada: %/%',pages,total; end if;
  begin
    perform public.payroll_copy_page(u,v,'payroll_rubric_entries',prev_id);
    raise exception 'Cursor incompleto aceito';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub',other_uid::text,true);
  if public.payroll_copy_manifest(other_uid)->>'copy_version' is not null then raise exception 'Outro titular não tem folha'; end if;
  begin
    perform public.payroll_copy_page(u,v,'payroll_rubric_entries');
    raise exception 'Titular errado acessou a página';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.save_my_monthly_payroll(u,'Fonte sintética',date '2040-01-01',1,0,1,
    '[{"code":"FAKE","label":"Rubrica sintética","nature":"earning","amount_cents":1}]',true);
  begin
    perform public.payroll_copy_page(u,v,'payroll_rubric_entries',prev_id,prev_line);
    raise exception 'Página posterior aceitou a versão antiga';
  exception when sqlstate 'QF412' then null; end;
end $$;
rollback;
