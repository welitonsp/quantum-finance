-- Testes dos impostos das compras (nfce_tributos): dono grava e lê, nota
-- repetida não duplica, sem UPDATE, valores inválidos recusados, outro
-- usuário não vê nem grava em nome alheio, MFA exigido, anon bloqueado.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_impostos_das_compras.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-0000000000f2');

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';

do $$
declare
  n int;
  criado timestamptz;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);

  insert into public.nfce_tributos (chave_acesso, emitente, emitido_em, total_cents, aproximado_cents, ibs_cents, cbs_cents, created_at)
  values ('52260711222333000181650010000001231123456780', 'SUPERMERCADO', '2026-11-10', 4962, 992, 5, 45, '2000-01-01');
  select count(*), max(created_at) into n, criado from public.nfce_tributos;
  if n <> 1 then raise exception 'FALHA: dono não gravou'; end if;
  if criado < now() - interval '1 minute' then raise exception 'FALHA: created_at veio do cliente'; end if;
  if (select user_id from public.nfce_tributos) <> '00000000-0000-0000-0000-0000000000f1' then
    raise exception 'FALHA: user_id errado';
  end if;

  -- a mesma nota de novo não duplica
  begin
    insert into public.nfce_tributos (chave_acesso, emitente, emitido_em, total_cents, aproximado_cents)
    values ('52260711222333000181650010000001231123456780', 'SUPERMERCADO', '2026-11-10', 4962, 992);
    raise exception 'FALHA: nota duplicada aceita';
  exception when unique_violation then null;
  end;

  -- sem nenhum imposto, chave inválida e valor negativo são recusados
  begin
    insert into public.nfce_tributos (chave_acesso, emitente, emitido_em, total_cents)
    values ('52260711222333000181650010000001231123456781', 'LOJA', '2026-11-10', 100);
    raise exception 'FALHA: aceitou nota sem imposto';
  exception when check_violation then null;
  end;
  begin
    insert into public.nfce_tributos (chave_acesso, emitente, emitido_em, total_cents, aproximado_cents)
    values ('123', 'LOJA', '2026-11-10', 100, 10);
    raise exception 'FALHA: aceitou chave inválida';
  exception when check_violation then null;
  end;
  begin
    insert into public.nfce_tributos (chave_acesso, emitente, emitido_em, total_cents, cbs_cents)
    values ('52260711222333000181650010000001231123456782', 'LOJA', '2026-11-10', 100, -1);
    raise exception 'FALHA: aceitou imposto negativo';
  exception when check_violation then null;
  end;

  -- sem UPDATE
  begin
    update public.nfce_tributos set cbs_cents = 0;
    raise exception 'FALHA: cliente alterou imposto';
  exception when insufficient_privilege then null;
  end;

  -- não grava em nome de outro usuário
  begin
    insert into public.nfce_tributos (user_id, chave_acesso, emitente, emitido_em, total_cents, cbs_cents)
    values ('00000000-0000-0000-0000-0000000000f2', '52260711222333000181650010000001231123456783', 'LOJA', '2026-11-10', 100, 1);
    raise exception 'FALHA: gravou em nome alheio';
  exception when insufficient_privilege then null;
  end;

  -- outro usuário não vê nem apaga
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
  select count(*) into n from public.nfce_tributos;
  if n <> 0 then raise exception 'FALHA: f2 viu impostos de f1'; end if;
  delete from public.nfce_tributos;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
  select count(*) into n from public.nfce_tributos;
  if n <> 1 then raise exception 'FALHA: f2 apagou impostos de f1'; end if;

  -- dono apaga
  delete from public.nfce_tributos;
  select count(*) into n from public.nfce_tributos;
  if n <> 0 then raise exception 'FALHA: dono não apagou'; end if;
end $$;

-- com TOTP verificado e sessão só com senha, nada passa
reset role;
insert into public.nfce_tributos (user_id, chave_acesso, emitente, emitido_em, total_cents, cbs_cents)
values ('00000000-0000-0000-0000-0000000000f1', '52260711222333000181650010000001231123456780', 'LOJA', '2026-11-10', 100, 1);
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000f1', 'verified');
set local role authenticated;
do $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
  perform set_config('request.jwt.claims', '{"aal":"aal1"}', true);
  select count(*) into n from public.nfce_tributos;
  if n <> 0 then raise exception 'FALHA: leu sem o segundo fator'; end if;
  begin
    insert into public.nfce_tributos (chave_acesso, emitente, emitido_em, total_cents, cbs_cents)
    values ('52260711222333000181650010000001231123456784', 'LOJA', '2026-11-10', 100, 1);
    raise exception 'FALHA: gravou sem o segundo fator';
  exception when insufficient_privilege then null;
  end;
end $$;

-- anon não lê
reset role;
set local role anon;
do $$ begin
  perform count(*) from public.nfce_tributos;
  raise exception 'FALHA: anon leu nfce_tributos';
exception when insufficient_privilege then null;
end $$;

rollback;
\echo 'rls_impostos_das_compras: OK'
