create table public.ir_dependent_counts (
  user_id uuid not null references auth.users(id) on delete cascade,
  calendar_year smallint not null check (calendar_year between 1900 and 9999),
  dependent_count smallint not null check (dependent_count between 0 and 99),
  primary key (user_id, calendar_year)
);

alter table public.ir_dependent_counts enable row level security;
revoke all on public.ir_dependent_counts from public, anon, authenticated;
grant select, insert, update (dependent_count) on public.ir_dependent_counts to authenticated;

create policy ir_dependent_counts_owner on public.ir_dependent_counts
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy ir_dependent_counts_mfa on public.ir_dependent_counts
  as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
create policy ir_dependent_counts_allowlist on public.ir_dependent_counts
  as restrictive for all to authenticated
  using ((select public.app_user_allowed())) with check ((select public.app_user_allowed()));
