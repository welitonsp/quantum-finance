-- D1 (GR01): excluir a conta não apaga dinheiro de outros membros.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_excluir_conta_grupos.sql
-- Cada cenário roda num savepoint desfeito; tudo termina em ROLLBACK. Dados fictícios.
-- Papéis: A dono (cota quitada), B pagou 30.000 em 3 cotas, C deve 10.000 a B, D sem obrigação.
\set QUIET on
begin;

insert into auth.users (id) values
  ('0000000a-0000-0000-0000-0000000d0101'), ('0000000b-0000-0000-0000-0000000d0101'),
  ('0000000c-0000-0000-0000-0000000d0101'), ('0000000d-0000-0000-0000-0000000d0101');
insert into auth.mfa_factors (user_id, status)
select id, 'verified' from auth.users where id::text like '%-0000000d0101';
insert into public.groups (id, owner_id, name) values
  ('9000000a-0000-0000-0000-0000000d0101', '0000000a-0000-0000-0000-0000000d0101', 'Grupo fictício');
insert into public.group_members (group_id, user_id, display_name, joined_at) values
  ('9000000a-0000-0000-0000-0000000d0101', '0000000a-0000-0000-0000-0000000d0101', 'A', '2026-01-01'),
  ('9000000a-0000-0000-0000-0000000d0101', '0000000d-0000-0000-0000-0000000d0101', 'D', '2026-01-02'),
  ('9000000a-0000-0000-0000-0000000d0101', '0000000b-0000-0000-0000-0000000d0101', 'B', '2026-01-03'),
  ('9000000a-0000-0000-0000-0000000d0101', '0000000c-0000-0000-0000-0000000d0101', 'C', '2026-01-04');
insert into public.group_expenses (id, group_id, description, total_cents, date, payer_id, payer_display_name, split_method) values
  ('9000000e-0000-0000-0000-0000000d0101', '9000000a-0000-0000-0000-0000000d0101', 'Despesa fictícia', 30000,
   '2026-12-01', '0000000b-0000-0000-0000-0000000d0101', 'B', 'igual');
insert into public.group_expense_shares (expense_id, user_id, display_name, amount_cents, paid) values
  ('9000000e-0000-0000-0000-0000000d0101', '0000000a-0000-0000-0000-0000000d0101', 'A', 10000, true),
  ('9000000e-0000-0000-0000-0000000d0101', '0000000b-0000-0000-0000-0000000d0101', 'B', 10000, true),
  ('9000000e-0000-0000-0000-0000000d0101', '0000000c-0000-0000-0000-0000000d0101', 'C', 10000, false);

-- Convites aceitos por B e C guardam o e-mail deles; o pendente é de quem não é membro.
update public.group_members set email = 'b@exemplo.test' where user_id = '0000000b-0000-0000-0000-0000000d0101';
update public.group_members set email = 'c@exemplo.test' where user_id = '0000000c-0000-0000-0000-0000000d0101';
insert into public.group_invites (group_id, group_name, inviter_id, inviter_display_name, invitee_email, status) values
  ('9000000a-0000-0000-0000-0000000d0101', 'Grupo fictício', '0000000a-0000-0000-0000-0000000d0101', 'A', 'b@exemplo.test', 'accepted'),
  ('9000000a-0000-0000-0000-0000000d0101', 'Grupo fictício', '0000000a-0000-0000-0000-0000000d0101', 'A', 'c@exemplo.test', 'accepted'),
  ('9000000a-0000-0000-0000-0000000d0101', 'Grupo fictício', '0000000a-0000-0000-0000-0000000d0101', 'A', 'e@exemplo.test', 'pending');

create function pg_temp.try_delete(uid text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', 'aal2',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, true);
  execute 'set local role authenticated';
  begin
    perform public.delete_my_account();
    execute 'reset role';
    return 'excluida';
  exception when others then
    execute 'reset role';
    return sqlstate || ':' || sqlerrm;
  end;
end $$;

do $$
declare r text;
begin
  -- C deve a B: bloqueado, nada apagado
  r := pg_temp.try_delete('0000000c-0000-0000-0000-0000000d0101');
  if r not like 'QF409%' then raise exception 'FALHA: cotista em aberto não foi bloqueado (%)', r; end if;
  if not exists (select 1 from auth.users where id = '0000000c-0000-0000-0000-0000000d0101') then raise exception 'FALHA: C apagado'; end if;

  -- B tem a receber de C: bloqueado, despesa e cotas intactas
  r := pg_temp.try_delete('0000000b-0000-0000-0000-0000000d0101');
  if r not like 'QF409%' then raise exception 'FALHA: pagador com valor a receber não foi bloqueado (%)', r; end if;
  if (select coalesce(sum(amount_cents), 0) from public.group_expense_shares) <> 30000 then raise exception 'FALHA: cotas mudaram'; end if;
end $$;

-- A é dono, sem valor em aberto: excluída, e o grupo passa ao membro mais antigo (D), com tudo preservado
savepoint s_a;
do $$
declare r text;
begin
  r := pg_temp.try_delete('0000000a-0000-0000-0000-0000000d0101');
  if r <> 'excluida' then raise exception 'FALHA: dono sem pendência não foi excluído (%)', r; end if;
  if (select owner_id from public.groups where id = '9000000a-0000-0000-0000-0000000d0101') <> '0000000d-0000-0000-0000-0000000d0101' then
    raise exception 'FALHA: grupo não passou ao membro mais antigo';
  end if;
  if (select count(*) from public.group_expenses) <> 1 then raise exception 'FALHA: despesa sumiu com o dono'; end if;
  if (select coalesce(sum(amount_cents), 0) from public.group_expense_shares where not paid) <> 10000 then
    raise exception 'FALHA: dívida de C com B sumiu';
  end if;
end $$;
rollback to savepoint s_a;

-- D sem obrigação: excluído, terceiros intactos
savepoint s_d;
do $$
begin
  if pg_temp.try_delete('0000000d-0000-0000-0000-0000000d0101') <> 'excluida' then raise exception 'FALHA: membro sem obrigação bloqueado'; end if;
  if (select count(*) from public.group_members) <> 3 or (select count(*) from public.group_expense_shares) <> 3 then
    raise exception 'FALHA: exclusão de D afetou terceiros';
  end if;
end $$;
rollback to savepoint s_d;

-- C quita a cota: B e C deixam de estar bloqueados
update public.group_expense_shares set paid = true, paid_at = now() where user_id = '0000000c-0000-0000-0000-0000000d0101';
savepoint s_c;
do $$
begin
  if pg_temp.try_delete('0000000c-0000-0000-0000-0000000d0101') <> 'excluida' then raise exception 'FALHA: cotista quitado continua bloqueado'; end if;
end $$;
-- Duas contas excluídas na mesma despesa. A terceira cota mantém a identidade.
do $$
begin
  if pg_temp.try_delete('0000000b-0000-0000-0000-0000000d0101') <> 'excluida' then
    raise exception 'pagador quitado continua bloqueado';
  end if;
  if not exists (
    select 1 from public.group_expenses e join public.group_expense_shares s on s.expense_id = e.id
    where e.id = '9000000e-0000-0000-0000-0000000d0101'
      and e.payer_id is null and e.payer_display_name = 'Conta excluída'
    group by e.id having sum(s.amount_cents) = e.total_cents and count(*) = 3 and bool_and(s.paid)
      and count(*) filter (where s.user_id is null and s.display_name = 'Conta excluída') = 2
      and count(*) filter (where s.user_id = '0000000a-0000-0000-0000-0000000d0101' and s.display_name = 'A') = 1
  ) then raise exception 'GR01: histórico quitado perdido ou identificável'; end if;
  -- O e-mail de quem saiu não fica no convite; o convite de outra pessoa continua.
  if (select array_agg(invitee_email) from public.group_invites) is distinct from array['e@exemplo.test'] then
    raise exception 'GR01: e-mail de conta excluída continua no convite do grupo';
  end if;
  -- Um membro comum não herda autorização do pagador removido.
  perform set_config('request.jwt.claim.sub', '0000000d-0000-0000-0000-0000000d0101', true);
  begin
    perform public.settle_group_expense_share('9000000e-0000-0000-0000-0000000d0101',
                                             '0000000a-0000-0000-0000-0000000d0101');
    raise exception 'GR01: membro quitou cota de terceiro';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback to savepoint s_c;

-- Todos os membros saem: o grupo e o histórico são apagados junto com o último.
do $$
declare u text;
begin
  foreach u in array array['0000000b', '0000000c', '0000000a', '0000000d'] loop
    if pg_temp.try_delete(u || '-0000-0000-0000-0000000d0101') <> 'excluida' then
      raise exception 'FALHA: % não foi excluída', u;
    end if;
  end loop;
  if exists (select 1 from public.groups) or exists (select 1 from public.group_expenses)
     or exists (select 1 from public.group_expense_shares) or exists (select 1 from public.group_invites) then
    raise exception 'GR01: sobrou registro de grupo sem membros';
  end if;
end $$;

rollback;
\echo 'rls_excluir_conta_grupos: OK'
