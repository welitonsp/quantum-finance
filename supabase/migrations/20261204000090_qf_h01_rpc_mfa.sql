-- QF-H01: defense in depth for authenticated SECURITY DEFINER RPCs.
-- Preserve existing signatures, bodies, grants and PostgREST pre-request gate.
-- Explicit allowlist; fail closed if a function's expected auth guard has drifted.
do $migration$
declare
  sig text;
  oid_fn regprocedure;
  definition text;
  patched text;
  auth_guard constant text := '(if (v_uid|auth[.]uid[(][)]) is null then[[:space:]]+raise exception [^;]+;[[:space:]]+end if;)';
begin
  foreach sig in array array[
    'accept_group_invite(uuid,uuid,text)',
    'consume_ai_call()',
    'create_group(text,text,text)',
    'create_group_expense(uuid,text,bigint,text,text,text,text,jsonb)',
    'create_group_invite(uuid,text,text)',
    'create_transfer(uuid,uuid,bigint,date,text,text)',
    'execute_agent_action(jsonb)',
    'log_data_processing_event(text,text)',
    'mark_recurring_executed(uuid,uuid,text)',
    'record_price_observation(text,text,bigint,text,text,date,uuid)',
    'reject_group_invite(uuid)',
    'settle_group_expense_share(uuid,uuid)'
  ] loop
    oid_fn := ('public.' || sig)::regprocedure;
    definition := pg_get_functiondef(oid_fn);
    if definition ~* 'if not public[.]mfa_ok[(][)] then' then
      continue;
    end if;
    if not definition ~* auth_guard then
      raise exception 'QF-H01: unexpected authentication guard in %', sig;
    end if;
    patched := regexp_replace(definition, auth_guard,
      E'\\1\n  if not public.mfa_ok() then\n    raise exception ''verificação em duas etapas necessária'' using errcode = ''42501'', detail = ''mfa_required'';\n  end if;', 'i');
    if patched = definition then
      raise exception 'QF-H01: unable to patch %', sig;
    end if;
    execute patched;
  end loop;
end
$migration$;

-- These read-only helpers are used by RLS policies. Return false rather than
-- raising for an insufficient session so policy evaluation remains safe.
create or replace function public.is_group_member(p_group_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.mfa_ok() and exists (
    select 1 from public.group_members
    where group_id = p_group_id and user_id = (select auth.uid())
  );
$$;

create or replace function public.is_group_owner(p_group_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.mfa_ok() and exists (
    select 1 from public.groups
    where id = p_group_id and owner_id = (select auth.uid())
  );
$$;

-- mfa_ok stays callable before challenge; existing delete/reconcile guards
-- remain untouched. Trigger-only functions and the scheduler are not gated
-- by a user JWT. No grants are broadened by this migration.
