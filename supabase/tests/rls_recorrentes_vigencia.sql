-- Base isolada de testes, com rollback.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000a731');
insert into public.recurring_tasks(user_id, description, value_cents, category, due_day, start_date, end_date)
values ('00000000-0000-0000-0000-00000000a731', 'Contrato curto', 1000, 'Outros', 31, '2027-01-31', '2027-02-28');

do $$
begin
  begin
    update public.recurring_tasks set end_date = '2026-12-31' where user_id = '00000000-0000-0000-0000-00000000a731';
    raise exception 'Aceitou fim anterior ao início';
  exception when check_violation then null;
  end;
  if public.recurring_period_due(14,'antecipar','2026-02-01','2026-02-14',null) is distinct from date '2026-02-14'
    or public.recurring_period_due(14,'postergar','2026-02-01',null,'2026-02-14') is distinct from date '2026-02-14'
    or public.recurring_period_due(14,'postergar','2026-02-01',null,null) is distinct from date '2026-02-18'
    then raise exception 'Erro no limite de dia útil'; end if;
  perform public.run_due_recurring_tasks('2026-12-31');
  perform public.run_due_recurring_tasks('2027-01-30');
  perform public.run_due_recurring_tasks('2027-01-31');
  perform public.run_due_recurring_tasks('2027-02-28');
  perform public.run_due_recurring_tasks('2027-02-28');
  perform public.run_due_recurring_tasks('2027-03-31');
  if (select array_agg(date order by date) from public.transactions where user_id = '00000000-0000-0000-0000-00000000a731')
    is distinct from array[date '2027-01-31', date '2027-02-28'] then raise exception 'Ocorrências incorretas'; end if;
end $$;
rollback;
