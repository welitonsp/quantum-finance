-- P15: páginas limitadas, cursores por PK e versão de cópia do titular.
begin;
create function public.payroll_copy_manifest(p_expected_user_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare v_uid uuid := auth.uid();
declare v_version uuid;
declare v_sources bigint;
declare v_records bigint;
declare v_rubrics bigint;
begin
  if v_uid is null or v_uid is distinct from p_expected_user_id or coalesce(auth.jwt() ->> 'aal','') <> 'aal2' then
    raise exception using errcode = '42501', message = 'payroll_session_required';
  end if;
  v_version := public.current_payroll_copy_version();
  select count(*) into v_sources from public.payroll_sources s where s.user_id = v_uid;
  select count(*) into v_records from public.payroll_monthly_records h where h.user_id = v_uid;
  select count(*) into v_rubrics from public.payroll_rubric_entries e where e.user_id = v_uid;
  if (v_version is null) <> (v_sources + v_records + v_rubrics = 0) then
    raise exception using errcode = 'QF412', message = 'payroll_copy_version_inconsistent';
  end if;
  return jsonb_build_object('copy_version', v_version, 'counts', jsonb_build_object(
    'payroll_sources',v_sources,'payroll_monthly_records',v_records,'payroll_rubric_entries',v_rubrics));
end;
$$;

create function public.payroll_copy_page(
  p_expected_user_id uuid, p_copy_version uuid, p_collection text,
  p_after_id uuid default null, p_after_line integer default null
)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare v_uid uuid := auth.uid();
declare v_page jsonb;
begin
  if v_uid is null or v_uid is distinct from p_expected_user_id or coalesce(auth.jwt() ->> 'aal','') <> 'aal2' then
    raise exception using errcode = '42501', message = 'payroll_session_required';
  end if;
  if p_copy_version is null or p_copy_version is distinct from public.current_payroll_copy_version() then
    raise exception using errcode = 'QF412', message = 'payroll_copy_outdated_or_missing';
  end if;
  if p_collection is null or p_collection not in ('payroll_sources','payroll_monthly_records','payroll_rubric_entries')
     or (p_collection <> 'payroll_rubric_entries' and p_after_line is not null)
     or (p_collection = 'payroll_rubric_entries' and (
         (p_after_id is null) <> (p_after_line is null) or p_after_line not between 1 and 1000
     )) then
    raise exception using errcode = '22023', message = 'payroll_copy_cursor_invalid';
  end if;
  case p_collection
  when 'payroll_sources' then
    select jsonb_agg(to_jsonb(s)-'user_id' order by s.id) into v_page
      from (select t.* from public.payroll_sources t where t.user_id = v_uid
      and (p_after_id is null or t.id > p_after_id) order by t.id limit 500) s;
  when 'payroll_monthly_records' then
    select jsonb_agg(to_jsonb(h)-array['user_id','normalized_sha256'] order by h.id) into v_page
      from (select t.* from public.payroll_monthly_records t where t.user_id = v_uid
      and (p_after_id is null or t.id > p_after_id) order by t.id limit 500) h;
  when 'payroll_rubric_entries' then
    select jsonb_agg(to_jsonb(e)-'user_id' order by e.record_id,e.line_no) into v_page
      from (select t.* from public.payroll_rubric_entries t where t.user_id = v_uid
      and (p_after_id is null or (t.record_id,t.line_no) > (p_after_id,p_after_line))
      order by t.record_id,t.line_no limit 500) e;
  end case;
  return jsonb_build_object('copy_version',p_copy_version,'rows',coalesce(v_page,'[]'::jsonb));
end;
$$;
revoke all on function public.payroll_copy_manifest(uuid) from public, anon, authenticated;
revoke all on function public.payroll_copy_page(uuid,uuid,text,uuid,integer) from public, anon, authenticated;
grant execute on function public.payroll_copy_manifest(uuid) to authenticated;
grant execute on function public.payroll_copy_page(uuid,uuid,text,uuid,integer) to authenticated;
commit;
