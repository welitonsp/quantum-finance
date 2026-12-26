-- Registro da exclusão por período e reimportação de lançamento excluído.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_registro_exclusao_periodo.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a7'),
  ('00000000-0000-0000-0000-0000000000a8');
insert into auth.mfa_factors (user_id, status)
select id, 'verified' from auth.users
where id in ('00000000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-0000000000a8');

create function pg_temp.login(uid text, auth_age_seconds int, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, true),
         set_config('request.jwt.claims', json_build_object(
           'sub', uid, 'aal', aal,
           'amr', json_build_array(json_build_object(
             'method', 'password',
             'timestamp', extract(epoch from now())::bigint - auth_age_seconds))
         )::text, true);
$$;
grant execute on function pg_temp.login(text, int, text) to authenticated;

set local role authenticated;

select pg_temp.login('00000000-0000-0000-0000-0000000000a8', 0) \g /dev/null
insert into public.transactions (description, value_cents, type, category, date)
values ('Outra pessoa', 999, 'saida', 'Outros', '2026-03-10');

select pg_temp.login('00000000-0000-0000-0000-0000000000a7', 0) \g /dev/null
insert into public.transactions (description, value_cents, type, category, date, import_hash) values
  ('Março 1', 100, 'saida', 'Outros', '2026-03-01', 'h-marco-1'),
  ('Março 2', 200, 'saida', 'Outros', '2026-03-31', 'h-marco-2'),
  ('Abril',   300, 'saida', 'Outros', '2026-04-01', 'h-abril');

do $qf$
declare v_label text;
begin
  -- senha antiga: não apaga e não registra
  perform pg_temp.login('00000000-0000-0000-0000-0000000000a7', 3600);
  begin
    perform public.delete_my_transactions('2026-03-01', '2026-03-31');
    raise exception 'FALHA: apagou sem confirmação recente';
  exception when sqlstate 'QF401' then null;
  end;
  if exists (select 1 from public.transaction_purges) then
    raise exception 'FALHA: registrou exclusão que não ocorreu';
  end if;

  perform pg_temp.login('00000000-0000-0000-0000-0000000000a7', 0);
  if public.delete_my_transactions('2026-03-01', '2026-03-31') <> 2 then
    raise exception 'FALHA: quantidade apagada';
  end if;
  if (select count(*) from public.transactions) <> 1 then
    raise exception 'FALHA: abril deveria continuar';
  end if;
  if not exists (select 1 from public.transaction_purges
                  where period_from = '2026-03-01' and period_to = '2026-03-31' and deleted_count = 2) then
    raise exception 'FALHA: exclusão sem registro';
  end if;
  select label into v_label from public.audit_timeline where entity = 'transaction_purges';
  if v_label is distinct from '2 lançamentos, de 01/03/2026 a 31/03/2026' then
    raise exception 'FALHA: rótulo na linha do tempo: %', v_label;
  end if;

  -- período vazio não gera registro
  if public.delete_my_transactions('2020-01-01', '2020-12-31') <> 0
     or (select count(*) from public.transaction_purges) <> 1 then
    raise exception 'FALHA: registrou exclusão vazia';
  end if;

  -- o cliente não escreve, altera nem apaga o registro
  begin
    insert into public.transaction_purges (user_id, deleted_count) values (auth.uid(), 5);
    raise exception 'FALHA: cliente gravou registro';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.transaction_purges set deleted_count = 1;
    raise exception 'FALHA: cliente alterou registro';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.transaction_purges;
    raise exception 'FALHA: cliente apagou registro';
  exception when insufficient_privilege then null;
  end;

  -- sem o segundo fator não lê
  perform pg_temp.login('00000000-0000-0000-0000-0000000000a7', 0, 'aal1');
  if exists (select 1 from public.transaction_purges) then
    raise exception 'FALHA: leu registro sem segundo fator';
  end if;

  -- outro usuário não vê o registro e continua com os dados dele
  perform pg_temp.login('00000000-0000-0000-0000-0000000000a8', 0);
  if exists (select 1 from public.transaction_purges)
     or exists (select 1 from public.audit_timeline where entity = 'transaction_purges')
     or (select count(*) from public.transactions) <> 1 then
    raise exception 'FALHA: isolamento entre usuários';
  end if;

  -- import_hash: ativo bloqueia, excluído libera, restaurar por cima bloqueia
  perform pg_temp.login('00000000-0000-0000-0000-0000000000a7', 0);
  begin
    insert into public.transactions (description, value_cents, type, category, date, import_hash)
    values ('Abril', 300, 'saida', 'Outros', '2026-04-01', 'h-abril');
    raise exception 'FALHA: duplicou lançamento ativo';
  exception when unique_violation then null;
  end;
  update public.transactions set deleted_at = now() where import_hash = 'h-abril';
  insert into public.transactions (description, value_cents, type, category, date, import_hash)
  values ('Abril', 300, 'saida', 'Outros', '2026-04-01', 'h-abril');
  if (select count(*) from public.transactions where import_hash = 'h-abril' and deleted_at is null) <> 1 then
    raise exception 'FALHA: excluído travou a reimportação';
  end if;
  begin
    update public.transactions set deleted_at = null where import_hash = 'h-abril' and deleted_at is not null;
    raise exception 'FALHA: restaurou por cima do reimportado';
  exception when unique_violation then null;
  end;
end $qf$;

rollback;
\echo 'OK: registro da exclusão por período e reimportação'
