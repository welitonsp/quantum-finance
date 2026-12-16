-- A ativação da gravação é separada da instalação do esquema.
begin;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000009671');
set local role authenticated;
do $$
declare u uuid := '00000000-0000-4000-8000-000000009671';
begin
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims','{"aal":"aal2"}',true);
  begin
    perform public.save_my_monthly_payroll(u,'Fonte fictícia',date '2037-01-01',1,0,1,
      '[{"code":"F","label":"Rubrica fictícia","nature":"earning","amount_cents":1}]',true);
    raise exception 'Escrita deveria estar desligada na instalação';
  exception when sqlstate 'QF503' then null; end;
  begin
    update public.payroll_write_control set enabled = true where singleton;
    raise exception 'Cliente não deve mudar ativação';
  exception when insufficient_privilege then null; end;
  if public.payroll_copy_manifest(u)->>'copy_version' is not null
     or exists(select from public.payroll_sources) then
    raise exception 'Gravação bloqueada deixou dados';
  end if;
end $$;
reset role;
update public.payroll_write_control set enabled = true where singleton;
set local role authenticated;
select public.save_my_monthly_payroll('00000000-0000-4000-8000-000000009671','Fonte fictícia',date '2037-01-01',1,0,1,
  '[{"code":"F","label":"Rubrica fictícia","nature":"earning","amount_cents":1}]',true);
reset role;
update public.payroll_write_control set enabled = false where singleton;
set local role authenticated;
do $$
declare u uuid := '00000000-0000-4000-8000-000000009671';
declare m jsonb;
begin
  begin
    perform public.save_my_monthly_payroll(u,'Fonte fictícia',date '2037-02-01',1,0,1,
      '[{"code":"F","label":"Rubrica fictícia","nature":"earning","amount_cents":1}]',true);
    raise exception 'Gravação foi aceita depois da desativação';
  exception when sqlstate 'QF503' then null; end;
  m := public.payroll_copy_manifest(u);
  if (m->'counts'->>'payroll_rubric_entries')::int <> 1 or m->>'copy_version' is null then
    raise exception 'Desativar gravação prejudicou a cópia existente';
  end if;
end $$;
reset role;
rollback;
