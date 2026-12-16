-- Protótipo local: preserva o guard de grupos e de login recente.
begin;
alter function public.delete_my_account() rename to delete_my_account_groups_internal;
revoke all on function public.delete_my_account_groups_internal() from public, anon, authenticated;

create function public.delete_my_account_with_payroll_copy(p_expected_user_id uuid,p_copy_version uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
declare v_version uuid;
begin
  if v_uid is null or v_uid is distinct from p_expected_user_id
     or coalesce(auth.jwt() ->> 'aal','') <> 'aal2' then
    raise exception using errcode = '42501', message = 'payroll_session_required';
  end if;
  -- As leituras DEPOIS do lock devem enxergar o commit que acabou de liberá-lo.
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception using errcode = 'QF412', message = 'payroll_copy_requires_current_snapshot';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qf-payroll/' || v_uid::text,0));
  select v.version into v_version from public.payroll_portability_versions v where v.user_id = v_uid;
  if v_version is distinct from p_copy_version
     or (v_version is null and exists(select 1 from public.payroll_sources s where s.user_id = v_uid)) then
    raise exception using errcode = 'QF412', message = 'payroll_copy_outdated_or_missing';
  end if;
  perform public.delete_my_account_groups_internal();
end;
$$;
revoke all on function public.delete_my_account_with_payroll_copy(uuid,uuid) from public, anon, authenticated;
grant execute on function public.delete_my_account_with_payroll_copy(uuid,uuid) to authenticated;

-- Clientes anteriores continuam funcionando só quando a ausência é verificada no banco.
create function public.delete_my_account()
returns void
language sql volatile security invoker set search_path = ''
as $$
  select public.delete_my_account_with_payroll_copy(auth.uid(),null::uuid);
$$;
revoke all on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;
commit;
