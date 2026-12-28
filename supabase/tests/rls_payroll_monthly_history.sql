-- P15: fixture fictícia; todo o estado deste teste é revertido.
begin;
-- Somente esta transação fictícia exercita gravação habilitada.
update public.payroll_write_control set enabled = true where singleton;
insert into auth.users (id) values
 ('00000000-0000-0000-0000-000000008151'),('00000000-0000-0000-0000-000000008152');
set local role authenticated;
do $$
declare
  actor uuid := '00000000-0000-0000-0000-000000008151';
  other_actor uuid := '00000000-0000-0000-0000-000000008152';
  rubrics jsonb := '[{"code":"F001","label":"Provento fictício","nature":"earning","amount_cents":500000},
    {"code":"NOVA-01","label":"Retenção fictícia","nature":"withholding","amount_cents":50000},
    {"code":"NOVA-01","label":"Retenção fictícia","nature":"withholding","amount_cents":50000}]';
  amended jsonb;
  a record;
  b record;
  snapshot jsonb;
  prior_copy uuid;
  fresh_copy uuid;
begin
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims','{"aal":"aal1"}',true);
  begin
    perform public.save_my_monthly_payroll(actor,'Fonte fictícia',date '2037-01-01',500000,100000,400000,rubrics,true);
    raise exception 'AAL1 não pode salvar folha';
  exception when insufficient_privilege then null; end;
  begin
    perform public.export_my_payroll(actor);
    raise exception 'AAL1 não pode exportar folha';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims','{"aal":"aal2"}',true);
  begin
    perform public.save_my_monthly_payroll(actor,'Não deve sobreviver',date '2037-01-01',500000,100000,400000,'[]'::jsonb,true);
    raise exception 'Rubricas ausentes não podem passar';
  exception when invalid_parameter_value then null; end;
  if exists (select 1 from public.payroll_sources) then raise exception 'A fonte órfã sobreviveu'; end if;
  select * into a from public.save_my_monthly_payroll(actor,'Fonte fictícia',date '2037-01-01',500000,100000,400000,rubrics,true);
  if a.result <> 'saved' or a.revision <> 1 then raise exception 'Primeira confirmação falhou'; end if;
  select * into b from public.save_my_monthly_payroll(actor,'Fonte fictícia',date '2037-01-01',500000,100000,400000,rubrics,true);
  if b.result <> 'already_saved' or b.record_id <> a.record_id then raise exception 'Reenvio criou outra folha'; end if;
  amended := jsonb_set(rubrics,'{0,amount_cents}','500001'::jsonb);
  select * into b from public.save_my_monthly_payroll(actor,'Fonte fictícia',date '2037-01-01',500001,100000,400001,amended,true);
  if b.result <> 'review_revision' or b.record_id <> a.record_id then raise exception 'Retificação não pediu revisão'; end if;
  select * into b from public.save_my_monthly_payroll(actor,'Fonte fictícia',date '2037-01-01',500001,100000,400001,amended,true,a.record_id);
  if b.result <> 'saved' or b.revision <> 2 then raise exception 'Retificação confirmada não criou versão'; end if;
  if (select count(*) from public.payroll_sources) <> 1
    or (select count(*) from public.payroll_monthly_records) <> 2
    or (select count(*) from public.payroll_rubric_entries) <> 6 then
    raise exception 'AAL2 não permitiu leitura da própria folha';
  end if;
  perform set_config('request.jwt.claims','{"aal":"aal1"}',true);
  if exists (select 1 from public.payroll_sources)
    or exists (select 1 from public.payroll_monthly_records)
    or exists (select 1 from public.payroll_rubric_entries) then
    raise exception 'AAL1 permitiu ler dados já gravados';
  end if;
  perform set_config('request.jwt.claims','{"aal":"aal2"}',true);
  snapshot := public.export_my_payroll(actor);
  if jsonb_array_length(snapshot -> 'payroll_monthly_records') <> 2
    or jsonb_array_length(snapshot -> 'payroll_rubric_entries') <> 6
    or snapshot::text like '%normalized_sha256%' or snapshot::text like '%user_id%' then
    raise exception 'Cópia parcial ou com campos internos';
  end if;
  prior_copy := (snapshot ->> 'copy_version')::uuid;
  if prior_copy is null then raise exception 'Cópia sem versão'; end if;
  perform public.save_my_monthly_payroll(actor,'Fonte fictícia',date '2037-02-01',500000,100000,400000,rubrics,true);
  fresh_copy := (public.export_my_payroll(actor) ->> 'copy_version')::uuid;
  if fresh_copy is null or fresh_copy = prior_copy then raise exception 'Versão não mudou'; end if;
  perform public.save_my_monthly_payroll(actor,'Fonte fictícia',date '2037-02-01',500000,100000,400000,rubrics,true);
  if public.current_payroll_copy_version() is distinct from fresh_copy then raise exception 'Reenvio não deve invalidar cópia'; end if;
  begin
    perform public.confirm_payroll_source('Endpoint privado');
    raise exception 'Helper não pode ser invocado pelo cliente';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',other_actor::text,true);
  if exists (select 1 from public.payroll_sources)
    or exists (select 1 from public.payroll_monthly_records)
    or exists (select 1 from public.payroll_rubric_entries) then
    raise exception 'AAL2 permitiu leitura de outro titular';
  end if;
  begin
    perform public.export_my_payroll(actor);
    raise exception 'Exportação aceitou sessão diferente do titular esperado';
  exception when insufficient_privilege then null; end;
  if jsonb_array_length(public.export_my_payroll(other_actor) -> 'payroll_rubric_entries') <> 0 then
    raise exception 'Exportação mostrou dados de outro titular';
  end if;
  begin
    perform public.save_my_monthly_payroll(actor,'Troca de sessão fictícia',date '2037-01-01',500000,100000,400000,rubrics,true);
    raise exception 'Prévia de outro titular não pode ser salva pela nova sessão';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_my_monthly_payroll(null,'Sem titular',date '2037-01-01',500000,100000,400000,rubrics,true);
    raise exception 'Gravação sem titular previsto passou';
  exception when insufficient_privilege then null; end;
  if exists (select 1 from public.payroll_sources) then raise exception 'Gravação rejeitada deixou fonte'; end if;
  perform public.save_my_monthly_payroll(other_actor,'Outra fonte',date '2037-01-01',500000,100000,400000,rubrics,true);

  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('aal','aal2','amr',
    jsonb_build_array(jsonb_build_object('timestamp',extract(epoch from now())::bigint)))::text,true);
  begin
    perform public.delete_my_account();
    raise exception 'Cliente antigo conseguiu apagar folha sem cópia';
  exception when sqlstate 'QF412' then null; end;
  begin
    perform public.delete_my_account_groups_internal();
    raise exception 'Endpoint interno pode contornar conferência';
  exception when insufficient_privilege then null; end;
  begin
    perform public.delete_my_account_with_payroll_copy(actor,prior_copy);
    raise exception 'Cópia anterior à gravação permitiu exclusão';
  exception when sqlstate 'QF412' then null; end;
  begin
    perform public.delete_my_account_with_payroll_copy(other_actor,fresh_copy);
    raise exception 'Titular divergente passou';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.payroll_rubric_entries) <> 9 then raise exception 'Bloqueio apagou registros'; end if;
  perform public.delete_my_account_with_payroll_copy(actor,fresh_copy);
  if exists (select 1 from public.payroll_sources) or exists (select 1 from public.payroll_rubric_entries) then
    raise exception 'Exclusão não removeu os registros do titular';
  end if;
  perform set_config('request.jwt.claim.sub',other_actor::text,true);
  if jsonb_array_length(public.export_my_payroll(other_actor) -> 'payroll_rubric_entries') <> 3 then
    raise exception 'Exclusão afetou outro titular';
  end if;
end $$;
reset role;
-- Verificar na conexão administrativa do CI, pois RLS pode ocultar linhas residuais.
do $verify_removal$
declare
  actor constant uuid := '00000000-0000-0000-0000-000000008151';
  other_actor constant uuid := '00000000-0000-0000-0000-000000008152';
begin
  if exists (select 1 from public.payroll_sources where user_id = actor)
    or exists (select 1 from public.payroll_monthly_records where user_id = actor)
    or exists (select 1 from public.payroll_rubric_entries where user_id = actor)
    or exists (select 1 from public.payroll_portability_versions where user_id = actor) then
    raise exception 'Exclusão deixou dados de folha residuais';
  end if;
  if (select count(*) from public.payroll_sources where user_id = other_actor) <> 1
    or (select count(*) from public.payroll_monthly_records where user_id = other_actor) <> 1
    or (select count(*) from public.payroll_rubric_entries where user_id = other_actor) <> 3 then
    raise exception 'Exclusão afetou os dados de folha de outro titular';
  end if;
end $verify_removal$;
rollback;
