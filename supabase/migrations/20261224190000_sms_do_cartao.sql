-- =============================================================================
-- Quantum Finance — caixa de entrada dos SMS do cartão (24/12/2026)
--
-- O iPhone (app Atalhos) repassa o SMS do banco para receive_card_sms. Aqui o
-- texto só é guardado: nada entra em lançamentos, saldo ou fatura.
--
-- * card_sms_keys: uma chave por usuário. O banco guarda só o resumo (sha256);
--   a chave aparece uma vez na tela. Criar outra ou apagar a linha cancela a
--   anterior na hora. Ela só serve para entregar SMS: não lê nem altera nada.
-- * card_sms_inbox: os textos recebidos. Sequências de 5 ou mais dígitos
--   (códigos, telefones, número de cartão) são cobertas antes de gravar;
--   valores como 12345,67 ficam.
-- * receive_card_sms é a única função deste arquivo que atende sem login.
--   Sem chave válida não grava. Limites: 2.000 caracteres e 200 SMS por dia.
--
-- * api_pre_request recusa toda função sem segundo fator. O iPhone não tem
--   sessão, então ela ganha uma única exceção: esta função, e só sem login.
--
-- Desfazer: restaurar api_pre_request da migration 20261217140000 e apagar as
-- 3 funções e as 2 tabelas daqui.
-- =============================================================================
begin;

create table public.card_sms_keys (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  key_hash     text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);

create table public.card_sms_inbox (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 2000),
  received_at timestamptz not null default now()
);
create index card_sms_inbox_user_idx on public.card_sms_inbox (user_id, received_at desc);

do $$
declare t text;
begin
  foreach t in array array['card_sms_keys', 'card_sms_inbox'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    -- a pessoa lê e apaga; gravar é só pelas funções abaixo
    execute format('grant select, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_owner_select', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_owner_delete', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t || '_mfa', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select public.app_user_allowed())) with check ((select public.app_user_allowed()))', t || '_allowlist', t);
  end loop;
end $$;

create or replace function public.card_sms_key_hash(p_key text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
$$;
revoke all on function public.card_sms_key_hash(text) from public, anon, authenticated;

-- Cria a chave (ou troca a atual) e a devolve uma única vez.
create or replace function public.create_card_sms_key()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_key text := 'qf_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if v_uid is null then raise exception 'login necessário' using errcode = 'QF401'; end if;
  if not public.app_user_allowed() then raise exception 'conta não liberada' using errcode = '42501'; end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  insert into public.card_sms_keys (user_id, key_hash) values (v_uid, public.card_sms_key_hash(v_key))
  on conflict (user_id) do update
    set key_hash = excluded.key_hash, created_at = now(), last_used_at = null;
  return v_key;
end;
$$;
revoke all on function public.create_card_sms_key() from public, anon;
grant execute on function public.create_card_sms_key() to authenticated;

-- Chamada pelo iPhone. A resposta nunca devolve o texto nem dados da conta.
create or replace function public.receive_card_sms(p_key text, p_text text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid  uuid;
  v_body text;
begin
  -- a trava da linha põe em fila dois SMS que chegam juntos
  select k.user_id into v_uid
    from public.card_sms_keys k
    join public.app_allowed_users a on a.user_id = k.user_id
   where k.key_hash = public.card_sms_key_hash(p_key)
     for update of k;
  if v_uid is null then raise exception 'chave inválida ou cancelada' using errcode = '42501'; end if;

  v_body := btrim(coalesce(p_text, ''), E' \t\r\n');
  if v_body = '' then raise exception 'mensagem vazia' using errcode = '22023'; end if;
  if char_length(v_body) > 2000 then raise exception 'mensagem grande demais' using errcode = '22023'; end if;
  v_body := regexp_replace(v_body, '\d{5,}(?!\d|,\d{2})', '•••••', 'g');

  update public.card_sms_keys set last_used_at = now() where user_id = v_uid;

  -- duas automações para o mesmo SMS entregam o texto quase juntas
  if exists (select 1 from public.card_sms_inbox
              where user_id = v_uid and body = v_body and received_at > now() - interval '2 minutes') then
    return 'SMS já recebido';
  end if;
  if (select count(*) from public.card_sms_inbox
       where user_id = v_uid and received_at > now() - interval '1 day') >= 200 then
    raise exception 'limite diário de SMS atingido' using errcode = '54000';
  end if;
  insert into public.card_sms_inbox (user_id, body) values (v_uid, v_body);
  return 'SMS recebido';
end;
$$;
revoke all on function public.receive_card_sms(text, text) from public;
grant execute on function public.receive_card_sms(text, text) to anon, authenticated;
comment on function public.receive_card_sms(text, text) is
  'Entrada dos SMS do cartão pelo iPhone. Atende sem login de propósito: a chave é a autorização.';

-- Igual à versão de 20261217140000, com a exceção da entrada de SMS.
create or replace function public.api_pre_request()
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_path text := coalesce(current_setting('request.path', true), '');
begin
  if auth.uid() is not null and not public.app_user_allowed() then
    raise exception 'acesso não liberado para esta conta' using errcode = '42501';
  end if;
  if auth.uid() is null and v_path = '/rpc/receive_card_sms' then
    return;
  end if;
  if v_path like '/rpc/%' and v_path <> '/rpc/mfa_ok' and not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
end;
$$;

commit;
