-- QF-H01: direct calls bypass the HTTP pre-request hook.
-- Run only against the isolated CI database; fixtures roll back.
\set QUIET on
begin;
insert into auth.users (id) values
 ('00000000-0000-0000-0000-0000000000e1'),
 ('00000000-0000-0000-0000-0000000000e2');
insert into auth.mfa_factors (user_id, status) values
 ('00000000-0000-0000-0000-0000000000e1', 'verified');
set local role authenticated;
do $$
declare
  stmt text;
  detail_text text;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true);
  perform set_config('request.jwt.claims','{"aal":"aal1"}',true);
  foreach stmt in array array[
    'select public.accept_group_invite(null,null,null)',
    'select public.consume_ai_call()',
    'select public.create_group(null,null,null)',
    'select public.create_group_expense(null,null,null,null,null,null,null,null)',
    'select public.create_group_invite(null,null,null)',
    'select public.create_transfer(null,null,null,null,null,null)',
    'select public.execute_agent_action(null)',
    'select public.log_data_processing_event(null,null)',
    'select public.mark_recurring_executed(null,null,null)',
    'select public.record_price_observation(null,null,null,null,null,null,null)',
    'select public.reject_group_invite(null)',
    'select public.settle_group_expense_share(null,null)'
  ] loop
    begin
      execute stmt;
      raise exception 'QF-H01: AAL1 accepted %', stmt;
    exception when insufficient_privilege then
      get stacked diagnostics detail_text = PG_EXCEPTION_DETAIL;
      if detail_text is distinct from 'mfa_required' then
        raise exception 'QF-H01: wrong rejection for %: %', stmt, detail_text;
      end if;
    end;
  end loop;
  perform set_config('request.jwt.claims','{"aal":"aal2"}',true);
  begin
    perform public.create_transfer(null,null,null,null,null,null);
    raise exception 'expected validation error';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e2',true);
  perform set_config('request.jwt.claims','{"aal":"aal1"}',true);
  begin
    perform public.create_transfer(null,null,null,null,null,null);
    raise exception 'QF-H01: AAL1 accepted for account without a verified factor';
  exception when insufficient_privilege then
    get stacked diagnostics detail_text = PG_EXCEPTION_DETAIL;
    if detail_text is distinct from 'mfa_required' then
      raise exception 'QF-H01: wrong rejection for account without a factor: %', detail_text;
    end if;
  end;
end $$;
rollback;
