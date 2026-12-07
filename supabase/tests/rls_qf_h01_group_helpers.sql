-- Synthetic fixtures only. Executed in disposable PostgreSQL CI.
\set QUIET on
begin;
insert into auth.users (id) values
 ('00000000-0000-0000-0000-0000000000f1'),
 ('00000000-0000-0000-0000-0000000000f2');
insert into auth.mfa_factors (user_id, status) values
 ('00000000-0000-0000-0000-0000000000f1', 'verified');
set local role authenticated;
do $$
declare
  g uuid;
  g2 uuid;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f1',true);
  perform set_config('request.jwt.claims','{"aal":"aal2","email":"fixture1@example.invalid"}',true);
  g := public.create_group('Grupo fictício MFA', null, 'Fixture');
  if g is null or public.is_group_member(g) is distinct from true
    or public.is_group_owner(g) is distinct from true then
    raise exception 'QF-H01: AAL2 owner cannot create or access group';
  end if;
  perform set_config('request.jwt.claims','{"aal":"aal1","email":"fixture1@example.invalid"}',true);
  if public.is_group_member(g) is distinct from false
    or public.is_group_owner(g) is distinct from false then
    raise exception 'QF-H01: AAL1 exposed membership or ownership';
  end if;
  if exists (select 1 from public.groups where id = g) then
    raise exception 'QF-H01: AAL1 exposed group through RLS';
  end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f2',true);
  perform set_config('request.jwt.claims','{"aal":"aal1","email":"fixture2@example.invalid"}',true);
  if public.is_group_member(g) is distinct from false
    or public.is_group_owner(g) is distinct from false then
    raise exception 'QF-H01: unrelated user accessed group';
  end if;
  perform set_config('request.jwt.claims','{"aal":"aal2","email":"fixture2@example.invalid"}',true);
  if public.is_group_member(g) is distinct from false
    or public.is_group_owner(g) is distinct from false then
    raise exception 'QF-H01: unrelated AAL2 user accessed group';
  end if;
  g2 := public.create_group('Segundo grupo fictício', null, 'Fixture');
  if g2 is null or public.is_group_member(g2) is distinct from true
    or public.is_group_owner(g2) is distinct from true then
    raise exception 'QF-H01: second AAL2 user cannot create or access own group';
  end if;
end $$;
rollback;
