-- P15: fixture fictícia; todo o estado deste teste é revertido.
begin;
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
begin
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims','{"aal":"aal1"}',true);
  begin
    perform public.save_my_monthly_payroll('Fonte fictícia',date '2037-01-01',500000,100000,400000,rubrics,true);
    raise exception 'AAL1 não pode salvar folha';
  exception when insufficient_privilege then null; end;
  begin
    perform public.export_my_payroll();
    raise exception 'AAL1 não pode exportar folha';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims','{"aal":"aal2"}',true);
  begin
    perform public.save_my_monthly_payroll('Não deve sobreviver',date '2037-01-01',500000,100000,400000,'[]'::jsonb,true);
    raise exception 'Rubricas ausentes não podem passar';
  exception when invalid_parameter_value then null; end;
  if exists (select 1 from public.payroll_sources) then raise exception 'A fonte órfã sobreviveu'; end if;
  select * into a from public.save_my_monthly_payroll('Fonte fictícia',date '2037-01-01',500000,100000,400000,rubrics,true);
  if a.result <> 'saved' or a.revision <> 1 then raise exception 'Primeira confirmação falhou'; end if;
  select * into b from public.save_my_monthly_payroll('Fonte fictícia',date '2037-01-01',500000,100000,400000,rubrics,true);
  if b.result <> 'already_saved' or b.record_id <> a.record_id then raise exception 'Reenvio criou outra folha'; end if;
  amended := jsonb_set(rubrics,'{0,amount_cents}','500001'::jsonb);
  select * into b from public.save_my_monthly_payroll('Fonte fictícia',date '2037-01-01',500001,100000,400001,amended,true);
  if b.result <> 'review_revision' or b.record_id <> a.record_id then raise exception 'Retificação não pediu revisão'; end if;
  select * into b from public.save_my_monthly_payroll('Fonte fictícia',date '2037-01-01',500001,100000,400001,amended,true,a.record_id);
  if b.result <> 'saved' or b.revision <> 2 then raise exception 'Retificação confirmada não criou versão'; end if;
  snapshot := public.export_my_payroll();
  if jsonb_array_length(snapshot -> 'payroll_monthly_records') <> 2
    or jsonb_array_length(snapshot -> 'payroll_rubric_entries') <> 6
    or snapshot::text like '%normalized_sha256%' or snapshot::text like '%user_id%' then
    raise exception 'Cópia parcial ou com campos internos';
  end if;
  begin
    perform public.confirm_payroll_source('Endpoint privado');
    raise exception 'Helper não pode ser invocado pelo cliente';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',other_actor::text,true);
  if jsonb_array_length(public.export_my_payroll() -> 'payroll_rubric_entries') <> 0 then
    raise exception 'Exportação mostrou dados de outro titular';
  end if;
  perform public.save_my_monthly_payroll('Outra fonte',date '2037-01-01',500000,100000,400000,rubrics,true);

  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('aal','aal2','amr',
    jsonb_build_array(jsonb_build_object('timestamp',extract(epoch from now())::bigint)))::text,true);
  perform public.delete_my_account();
  if exists (select 1 from public.payroll_sources) or exists (select 1 from public.payroll_rubric_entries) then
    raise exception 'Exclusão não removeu os registros do titular';
  end if;
  perform set_config('request.jwt.claim.sub',other_actor::text,true);
  if jsonb_array_length(public.export_my_payroll() -> 'payroll_rubric_entries') <> 3 then
    raise exception 'Exclusão afetou outro titular';
  end if;
end $$;
reset role;
rollback;
