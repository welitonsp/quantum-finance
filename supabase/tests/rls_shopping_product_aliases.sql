-- QPI-02: memória fiscal append-only, RLS, MFA, isolamento e reversão.
\set QUIET on
begin;
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000a2');

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';
do $$
declare
  n int;
  created timestamptz;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
  insert into public.shopping_product_alias_events
    (request_id, scope, source_description, description_key, event_type, family, category)
  values ('00000000-0000-0000-0000-000000000001', 'description', 'ARROZ TIPO 1 C', 'arroz tipo 1 c',
    'confirm', 'Arroz', 'Mercearia');

  select count(*), max(created_at) into n, created from public.shopping_product_aliases_current;
  if n <> 1 or created < now() - interval '1 minute' then raise exception 'FALHA: confirmação ou data inválida'; end if;

  -- Um request repetido não pode criar outro evento.
  begin
    insert into public.shopping_product_alias_events
      (request_id, scope, source_description, description_key, event_type, family, category)
    values ('00000000-0000-0000-0000-000000000001', 'description', 'ARROZ TIPO 1 C', 'arroz tipo 1 c',
      'confirm', 'Arroz', 'Mercearia');
    raise exception 'FALHA: request duplicado';
  exception when unique_violation then null;
  end;

  -- A identidade fiscal do emitente tem escopo separado da descrição geral.
  insert into public.shopping_product_alias_events
    (request_id, scope, source_description, description_key, issuer_cnpj, fiscal_code, event_type, family, category)
  values ('00000000-0000-0000-0000-000000000002', 'issuer', 'ARROZ TIPO 1 C', 'arroz tipo 1 c',
    '11222333000181', '001', 'confirm', 'Arroz especial', 'Mercearia');
  if (select count(*) from public.shopping_product_aliases_current) <> 2 then
    raise exception 'FALHA: escopos indevidamente unidos';
  end if;

  -- Nova correção só troca a visão, não modifica o passado.
  insert into public.shopping_product_alias_events
    (request_id, scope, source_description, description_key, event_type, family, category)
  values ('00000000-0000-0000-0000-000000000003', 'description', 'ARROZ TIPO 1 C', 'arroz tipo 1 c',
    'confirm', 'Arroz revisado', 'Mercearia');
  if (select family from public.shopping_product_aliases_current where scope = 'description') <> 'Arroz revisado' then
    raise exception 'FALHA: última confirmação não aplicada';
  end if;
  if (select count(*) from public.shopping_product_alias_events) <> 3 then
    raise exception 'FALHA: histórico não preservado';
  end if;

  insert into public.shopping_product_alias_events
    (request_id, scope, source_description, description_key, event_type)
  values ('00000000-0000-0000-0000-000000000004', 'description', 'ARROZ TIPO 1 C', 'arroz tipo 1 c', 'revert');
  if exists (select 1 from public.shopping_product_aliases_current where scope = 'description') then
    raise exception 'FALHA: reversão ressuscitou classificação anterior';
  end if;
  if (select count(*) from public.shopping_product_alias_events) <> 4 then
    raise exception 'FALHA: reversão apagou histórico';
  end if;

  -- Proteção de forma, categoria, titular e timestamp.
  begin
    insert into public.shopping_product_alias_events
      (request_id, scope, source_description, description_key, event_type, family, category)
    values ('00000000-0000-0000-0000-000000000005', 'issuer', 'ARROZ', 'arroz', 'confirm', 'Arroz', 'Mercearia');
    raise exception 'FALHA: emitente/código ausentes';
  exception when check_violation then null;
  end;
  begin
    insert into public.shopping_product_alias_events
      (request_id, scope, source_description, description_key, event_type, family, category)
    values ('00000000-0000-0000-0000-000000000006', 'description', 'ARROZ', 'arroz', 'confirm', 'Arroz', 'Inválida');
    raise exception 'FALHA: categoria fora da taxonomia';
  exception when check_violation then null;
  end;
  begin
    insert into public.shopping_product_alias_events
      (request_id, user_id, scope, source_description, description_key, event_type, family, category)
    values ('00000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000a2',
      'description', 'ARROZ', 'arroz', 'confirm', 'Arroz', 'Mercearia');
    raise exception 'FALHA: titular forjado';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.shopping_product_alias_events
      (request_id, created_at, scope, source_description, description_key, event_type, family, category)
    values ('00000000-0000-0000-0000-000000000008', '2000-01-01', 'description',
      'ARROZ', 'arroz', 'confirm', 'Arroz', 'Mercearia');
    raise exception 'FALHA: timestamp forjado';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.shopping_product_alias_events set family = 'Alterado';
    raise exception 'FALHA: evento editável';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.shopping_product_alias_events;
    raise exception 'FALHA: evento apagável';
  exception when insufficient_privilege then null;
  end;

  -- Outro usuário não vê nem a view nem a tabela, e a mesma chave não colide.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', true);
  if (select count(*) from public.shopping_product_alias_events) <> 0 or
     (select count(*) from public.shopping_product_aliases_current) <> 0 then
    raise exception 'FALHA: vazamento entre usuários';
  end if;
  insert into public.shopping_product_alias_events
    (request_id, scope, source_description, description_key, event_type, family, category)
  values ('00000000-0000-0000-0000-000000000001', 'description', 'ARROZ TIPO 1 C', 'arroz tipo 1 c',
    'confirm', 'Outro arroz', 'Mercearia');
  if (select family from public.shopping_product_aliases_current) <> 'Outro arroz' then
    raise exception 'FALHA: memória não pessoal';
  end if;
end $$;

-- MFA de verdade é obrigatório.
reset role;
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000a1', 'verified');
set local role authenticated;
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
  perform set_config('request.jwt.claims', '{"aal":"aal1"}', true);
  if (select count(*) from public.shopping_product_aliases_current) <> 0 then
    raise exception 'FALHA: view sem MFA';
  end if;
  begin
    insert into public.shopping_product_alias_events
      (request_id, scope, source_description, description_key, event_type, family, category)
    values ('00000000-0000-0000-0000-000000000009', 'description', 'ARROZ', 'arroz', 'confirm', 'Arroz', 'Mercearia');
    raise exception 'FALHA: confirmação sem MFA';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
set local role anon;
do $$ begin
  perform count(*) from public.shopping_product_aliases_current;
  raise exception 'FALHA: anon leu a view';
exception when insufficient_privilege then null;
end $$;
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
do $$ begin
  if exists (select 1 from public.shopping_product_alias_events where user_id = '00000000-0000-0000-0000-0000000000a1') then
    raise exception 'FALHA: exclusão do titular não removeu eventos';
  end if;
end $$;
rollback;
\echo 'rls_shopping_product_aliases: OK'
