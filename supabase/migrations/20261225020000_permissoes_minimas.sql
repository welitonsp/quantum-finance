-- Permissões mínimas no banco: objeto novo nasce sem acesso para o app e cada
-- migration concede só o que a tela usa. Também dá prazo ao código do
-- autenticador no servidor. Não altera dados; as políticas de linha continuam.
begin;

-- 1. Objetos novos criados pelas migrations nascem fechados.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- O acesso de PUBLIC a funções é padrão do PostgreSQL e só sai sem o schema.
alter default privileges revoke execute on functions from public;

-- 2. Nas tabelas atuais, o app fica só com ler, incluir, alterar e apagar linhas
--    onde já podia. Sequências são usadas pelo próprio banco (identity).
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on function public.shopping_items_valid(jsonb) from public, anon;
grant execute on function public.shopping_items_valid(jsonb) to authenticated;
revoke execute on function public.tx_guard_transfer() from public, anon, authenticated;

-- 3. Código do autenticador digitado há mais de 31 dias não vale na API. O app
--    pede um novo aos 30, então a pessoa nunca chega neste erro.
create or replace function public.api_pre_request()
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_path text := coalesce(current_setting('request.path', true), '');
  v_totp numeric;
begin
  if auth.uid() is not null and not public.app_user_allowed() then
    raise exception 'acesso não liberado para esta conta' using errcode = '42501';
  end if;
  if v_path like '/rpc/%' and v_path <> '/rpc/mfa_ok' and not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
  if public.mfa_ok() then
    select max((entry ->> 'timestamp')::numeric) into v_totp
      from jsonb_array_elements(
        case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
      ) as entry
     where jsonb_typeof(entry) = 'object' and entry ->> 'method' = 'totp'
       and jsonb_typeof(entry -> 'timestamp') = 'number';
    if v_totp < extract(epoch from now()) - 31 * 86400 then
      raise exception 'verificação em duas etapas necessária' using errcode = '42501';
    end if;
  end if;
end;
$$;

commit;

notify pgrst, 'reload schema';
