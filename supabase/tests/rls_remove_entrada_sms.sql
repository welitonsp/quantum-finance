-- A entrada de SMS sem login saiu e nenhuma função volta a atender sem segundo fator.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_remove_entrada_sms.sql
\set QUIET on
begin;
do $$ begin
  if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relname in ('card_sms_keys', 'card_sms_inbox'))
     or exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('receive_card_sms', 'create_card_sms_key', 'card_sms_key_hash')) then
    raise exception 'FALHA: sobrou parte da entrada de SMS'; end if;
end $$;
set local role anon;
select set_config('request.path', '/rpc/receive_card_sms', true) \g /dev/null
do $$ begin
  perform public.api_pre_request();
  raise exception 'FALHA: api_pre_request ainda abre exceção';
exception when insufficient_privilege then null; end $$;
rollback;
