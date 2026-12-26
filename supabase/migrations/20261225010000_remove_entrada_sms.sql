-- Remove a entrada automática de SMS (20261224190000), que ficou sem uso: as
-- compras entram por «Colar SMS». Publicar depois do app que não lê mais
-- card_sms_inbox. Para com erro se houver SMS guardado, em vez de apagá-lo.
begin;

do $$ begin
  if exists (select 1 from public.card_sms_inbox) then
    raise exception 'há SMS guardado em card_sms_inbox: confira antes de apagar';
  end if;
end $$;

-- Igual à versão de 20261217140000: nenhuma função atende sem segundo fator.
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
  if v_path like '/rpc/%' and v_path <> '/rpc/mfa_ok' and not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
end;
$$;

drop function public.receive_card_sms(text, text);
drop function public.create_card_sms_key();
drop function public.card_sms_key_hash(text);
drop table public.card_sms_inbox;
drop table public.card_sms_keys;

commit;
