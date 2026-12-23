-- =============================================================================
-- Quantum Finance — lembrete de contas no celular (23/12/2026)
--
-- Todo dia às 11:00 UTC (8h em Brasília) o pg_cron monta o aviso de quem tem
-- aparelho cadastrado e conta vencendo hoje, amanhã ou vencida ontem. O aviso só
-- leva quantidades: nenhum nome, valor ou dado pessoal sai do banco.
--
-- * push_outbox: fila de avisos. Um por usuário e dia (dedupe_key).
-- * push_server: linha única com as chaves do envio (VAPID, geradas pela própria
--   função de borda na primeira execução) e a senha que o banco usa para chamá-la.
--   Só o servidor lê. function_url fica vazia até a função ser publicada; vazia,
--   nada é enviado (é assim nos bancos de teste).
-- * O aparelho é a inscrição Web Push guardada em push_tokens (tabela já
--   existente, com RLS, fora da cópia de dados e apagada com a conta).
--
-- A função de borda "lembrete-contas" lê a fila, cifra e entrega. Grátis: usa o
-- serviço de avisos do próprio navegador, sem Firebase.
-- =============================================================================
begin;

create table public.push_server (
  id                boolean primary key default true check (id),
  call_token        text not null,
  function_url      text check (function_url ~ '^https://'),
  vapid_public_key  text,
  vapid_private_jwk jsonb,
  check ((vapid_public_key is null) = (vapid_private_jwk is null))
);
insert into public.push_server (call_token)
values (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

create table public.push_outbox (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  dedupe_key text not null,
  title      text not null check (char_length(title) <= 80),
  body       text not null check (char_length(body) <= 200),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  unique (user_id, dedupe_key)
);

do $$
declare t text;
begin
  foreach t in array array['push_server', 'push_outbox'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t || '_mfa', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select public.app_user_allowed())) with check ((select public.app_user_allowed()))', t || '_allowlist', t);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant select, insert, update, delete on public.%I to service_role', t);
    end if;
  end loop;
end $$;
comment on table public.push_server is 'Chaves do envio de avisos. Sem políticas permissivas: ninguém da API lê.';

-- A chave pública é a única parte que o aparelho precisa.
create or replace function public.push_public_key()
returns text language sql stable security definer set search_path = '' as $$
  select vapid_public_key from public.push_server where auth.uid() is not null and public.mfa_ok();
$$;
revoke all on function public.push_public_key() from public, anon;
grant execute on function public.push_public_key() to authenticated;

-- Chama a função de borda. Sem pg_net ou sem endereço, não faz nada.
create or replace function public.push_deliver()
returns void language plpgsql security definer set search_path = '' as $$
declare v public.push_server%rowtype;
begin
  select * into v from public.push_server;
  if v.function_url is null or to_regnamespace('net') is null then return; end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 20000)'
    using v.function_url, jsonb_build_object('Content-Type', 'application/json', 'x-call-token', v.call_token);
end;
$$;
revoke all on function public.push_deliver() from public, anon, authenticated;

create or replace function public.queue_bill_reminders(
  p_today date default (now() at time zone 'America/Sao_Paulo')::date
)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_user  uuid;
  v_today int; v_tomorrow int; v_late int; v_new_late int;
  v_parts text[];
  v_count int := 0;
begin
  delete from public.push_outbox where created_at < now() - interval '7 days';
  for v_user in
    select distinct p.user_id from public.push_tokens p
      join public.app_allowed_users a on a.user_id = p.user_id
  loop
    begin
      select count(*) filter (where status = 'a_vencer' and due_date = p_today),
             count(*) filter (where status = 'a_vencer' and due_date = p_today + 1),
             count(*) filter (where status = 'atrasada'),
             count(*) filter (where status = 'atrasada' and due_date = p_today - 1)
        into v_today, v_tomorrow, v_late, v_new_late
        from public.bills_of(v_user, p_today);
      -- atraso antigo sozinho não repete aviso todo dia
      if v_today + v_tomorrow + v_new_late = 0 then continue; end if;
      v_parts := array_remove(array[
        case when v_today > 0 then v_today || case when v_today = 1 then ' conta vence hoje' else ' contas vencem hoje' end end,
        case when v_tomorrow > 0 then v_tomorrow || case when v_tomorrow = 1 then ' conta vence amanhã' else ' contas vencem amanhã' end end,
        case when v_late > 0 then v_late || case when v_late = 1 then ' conta atrasada' else ' contas atrasadas' end end
      ], null);
      insert into public.push_outbox (user_id, dedupe_key, title, body)
      values (v_user, 'contas-' || p_today, 'Contas a pagar', array_to_string(v_parts, ' · '))
      on conflict (user_id, dedupe_key) do nothing;
      if found then v_count := v_count + 1; end if;
    exception when others then
      raise warning 'lembrete não montado (sqlstate %)', sqlstate;
    end;
  end loop;
  if v_count > 0 then perform public.push_deliver(); end if;
  return v_count;
end;
$$;
revoke all on function public.queue_bill_reminders(date) from public, anon, authenticated;

-- Aviso de teste pelo caminho real, no máximo um por minuto.
create or replace function public.request_test_push()
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'login necessário' using errcode = 'QF401'; end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if not exists (select 1 from public.push_tokens where user_id = v_uid) then
    raise exception 'nenhum aparelho cadastrado' using errcode = 'P0002';
  end if;
  insert into public.push_outbox (user_id, dedupe_key, title, body)
  values (v_uid, 'teste-' || to_char(now(), 'YYYYMMDDHH24MI'), 'Contas a pagar', 'Lembretes funcionando neste aparelho.')
  on conflict (user_id, dedupe_key) do nothing;
  if found then perform public.push_deliver(); end if;
end;
$$;
revoke all on function public.request_test_push() from public, anon;
grant execute on function public.request_test_push() to authenticated;

commit;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron indisponível (ambiente local) — agendamento ignorado';
    return;
  end if;
  create extension if not exists pg_cron;
  perform cron.schedule('qf-lembrete-contas', '0 11 * * *', 'select public.queue_bill_reminders()');
end $$;
