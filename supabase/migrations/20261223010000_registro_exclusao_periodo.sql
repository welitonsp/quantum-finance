-- =============================================================================
-- Quantum Finance — registro da exclusão por período e reimportação de excluídos
--
-- 1. transaction_purges: delete_my_transactions apaga de verdade os lançamentos
--    e o histórico deles. Passa a deixar uma linha com data, período pedido e
--    quantidade. Não guarda descrição, valor nem conta do que foi apagado.
--    Só a RPC grava; o dono só lê. Aparece na linha do tempo (audit_timeline).
-- 2. import_hash único só entre lançamentos ativos: um lançamento excluído não
--    impede mais importar o mesmo item de novo. O app continua deixando os
--    excluídos de fora por padrão e só os traz quando a pessoa pede.
--
-- O índice novo é criado antes de o antigo sair, então a garantia contra
-- duplicados nunca fica descoberta. Nenhum dado é apagado ou alterado.
-- =============================================================================

create table public.transaction_purges (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  period_from   date,
  period_to     date,
  deleted_count integer not null check (deleted_count > 0),
  created_at    timestamptz not null default now()
);
create index transaction_purges_user_idx on public.transaction_purges (user_id, created_at desc);

alter table public.transaction_purges enable row level security;
revoke all on public.transaction_purges from public, anon, authenticated;
grant select on public.transaction_purges to authenticated;
create policy transaction_purges_owner_select on public.transaction_purges for select to authenticated
  using ((select auth.uid()) = user_id);
create policy transaction_purges_mfa on public.transaction_purges as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
create policy transaction_purges_allowlist on public.transaction_purges as restrictive for all to authenticated
  using ((select public.app_user_allowed())) with check ((select public.app_user_allowed()));

create or replace function public.delete_my_transactions(p_from date default null, p_to date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_last_auth bigint;
  v_count     integer;
begin
  if v_uid is null then
    raise exception 'não autenticado' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'período inválido' using errcode = '22023';
  end if;

  select max((m ->> 'timestamp')::bigint)
    into v_last_auth
    from jsonb_array_elements(
           case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
         ) as m
   where (m ->> 'timestamp') ~ '^\d{1,12}$';

  if v_last_auth is null or v_last_auth < extract(epoch from now())::bigint - 300 then
    raise exception 'confirme a senha para excluir os lançamentos' using errcode = 'QF401';
  end if;

  delete from public.transactions
   where user_id = v_uid
     and (p_from is null or date >= p_from)
     and (p_to   is null or date <= p_to);
  get diagnostics v_count = row_count;

  -- Mesma transação da exclusão: ou as duas coisas ficam gravadas, ou nenhuma.
  if v_count > 0 then
    insert into public.transaction_purges (user_id, period_from, period_to, deleted_count)
    values (v_uid, p_from, p_to, v_count);
  end if;
  return v_count;
end;
$$;

revoke all on function public.delete_my_transactions(date, date) from public, anon;
grant execute on function public.delete_my_transactions(date, date) to authenticated;

create or replace view public.audit_timeline
with (security_invoker = on) as
  select 'tx-' || h.id                         as id,
         'transactions'::text                  as entity,
         h.transaction_id                      as row_id,
         h.user_id,
         h.action,
         h.origin,
         h.changed_fields,
         coalesce(h.after ->> 'description', h.before ->> 'description') as label,
         h.created_at
    from public.transaction_history h
  union all
  select 'acc-' || h.id,
         'accounts'::text,
         h.account_id,
         h.user_id,
         h.action,
         h.origin,
         h.changed_fields,
         coalesce(h.after ->> 'name', h.before ->> 'name'),
         h.created_at
    from public.account_history h
  union all
  select 'plan-' || h.id,
         h.table_name,
         h.row_id,
         h.user_id,
         h.action,
         h.origin,
         h.changed_fields,
         coalesce(h.after ->> 'name', h.before ->> 'name',
                  h.after ->> 'description', h.before ->> 'description',
                  h.after ->> 'category', h.before ->> 'category'),
         h.created_at
    from public.planning_history h
  union all
  select 'purge-' || p.id,
         'transaction_purges'::text,
         null::uuid,
         p.user_id,
         'DELETE'::text,
         'manual'::text,
         '{}'::text[],
         p.deleted_count || case when p.deleted_count = 1 then ' lançamento' else ' lançamentos' end
           || case
                when p.period_from is null and p.period_to is null then ', de todas as datas'
                when p.period_from is null then ', até ' || to_char(p.period_to, 'DD/MM/YYYY')
                when p.period_to is null then ', a partir de ' || to_char(p.period_from, 'DD/MM/YYYY')
                else ', de ' || to_char(p.period_from, 'DD/MM/YYYY') || ' a ' || to_char(p.period_to, 'DD/MM/YYYY')
              end,
         p.created_at
    from public.transaction_purges p;

revoke all on public.audit_timeline from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.audit_timeline from authenticated;
grant select on public.audit_timeline to authenticated;

create unique index transactions_user_import_hash_ativo_uidx
  on public.transactions (user_id, import_hash)
  where import_hash is not null and deleted_at is null;
drop index public.transactions_user_import_hash_uidx;
