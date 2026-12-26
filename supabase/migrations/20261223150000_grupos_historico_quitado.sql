-- GR01, etapa 2. A exclusão do grupo continua removendo as despesas.
-- A exclusão de um usuário preserva valores, datas e número de cotas.
-- Aplicar em transação, após backup verificado. O ID antigo não é recuperável
-- depois de anonimizado. A interface compatível deve ser publicada primeiro.
begin;

alter table public.group_expense_shares
  drop constraint group_expense_shares_pkey,
  drop constraint group_expense_shares_user_id_fkey,
  alter column user_id drop not null,
  add column share_id uuid not null default gen_random_uuid(),
  add primary key (share_id),
  add unique (expense_id, user_id),
  add foreign key (user_id) references auth.users(id) on delete set null;

alter table public.group_expenses
  drop constraint group_expenses_payer_id_fkey,
  alter column payer_id drop not null,
  add foreign key (payer_id) references auth.users(id) on delete set null;

-- A RPC mantém MFA, cópia da folha, sucessão e bloqueio de obrigações.
-- Revalidar também na ação da FK, inclusive em exclusões concorrentes.
create function public.gr01_remove_payer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.group_expense_shares
             where expense_id = old.id and user_id <> old.payer_id
               and amount_cents > 0 and not paid) then
    raise exception 'há valores em aberto em grupos compartilhados'
      using errcode = 'QF409', detail = 'group_obligations_open';
  end if;
  new.payer_display_name := 'Conta excluída';
  return new;
end;
$$;
revoke all on function public.gr01_remove_payer() from public, anon, authenticated;
create trigger gr01_remove_payer before update of payer_id on public.group_expenses
  for each row when (new.payer_id is null) execute function public.gr01_remove_payer();

create function public.gr01_remove_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not old.paid and old.amount_cents > 0 and exists (
      select 1 from public.group_expenses where id = old.expense_id and payer_id <> old.user_id
  ) then
    raise exception 'há valores em aberto em grupos compartilhados'
      using errcode = 'QF409', detail = 'group_obligations_open';
  end if;
  -- Cota própria do pagador ou de valor zero não constitui dívida.
  new.paid := true;
  new.display_name := 'Conta excluída';
  return new;
end;
$$;
revoke all on function public.gr01_remove_member() from public, anon, authenticated;
create trigger gr01_remove_member before update of user_id on public.group_expense_shares
  for each row when (new.user_id is null) execute function public.gr01_remove_member();

-- O convite aceito guarda o e-mail de quem entrou e os membros do grupo o leem.
-- Quando a pessoa sai do grupo (hoje, só pela exclusão da conta), ele é apagado.
create function public.gr01_forget_member_invites() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.group_invites
   where group_id = old.group_id and invitee_email = lower(btrim(old.email));
  return null;
end;
$$;
revoke all on function public.gr01_forget_member_invites() from public, anon, authenticated;
create trigger gr01_forget_member_invites after delete on public.group_members
  for each row execute function public.gr01_forget_member_invites();

-- Comparação de autorização segura quando payer_id é NULL.
-- Preserva a guarda MFA da migration QF-H01 e recusa uma definição inesperada.
do $gr01$
declare
  definition text := pg_get_functiondef('public.settle_group_expense_share(uuid,uuid)'::regprocedure);
begin
  if position('if not public.mfa_ok() then' in definition) = 0
     or position('v_uid <> v_expense.payer_id' in definition) = 0 then
    raise exception 'GR01: revisar definição de settle_group_expense_share antes de migrar';
  end if;
  execute replace(definition, 'v_uid <> v_expense.payer_id', 'v_uid is distinct from v_expense.payer_id');
end
$gr01$;
commit;
