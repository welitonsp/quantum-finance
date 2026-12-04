-- =============================================================================
-- Quantum Finance — excluir lançamentos de uma vez, por período (pelo próprio usuário)
--
-- Apaga de verdade (não é soft-delete) as transações do usuário com data entre
-- p_from e p_to (inclusive; nulo = sem limite daquele lado, os dois nulos =
-- tudo), para ele limpar um ano inteiro de uma vez e reimportar o extrato: a importação deduplica também
-- contra lançamentos apagados, então um soft-delete faria a reimportação pular
-- tudo. O histórico de cada transação vai junto (on delete cascade).
--
-- Mesma proteção da exclusão da conta (delete_my_account):
--   • verificação em duas etapas cumprida (mfa_ok);
--   • login recente: o app pede a senha (e o código TOTP, se houver) logo antes
--     de chamar, e o claim "amr" do JWT precisa ter até 5 minutos → senão QF401.
-- Contas, cartões, orçamentos, metas e categorias ficam intactos.
-- Devolve quantos lançamentos foram apagados. Sem DROP.
-- =============================================================================

create or replace function public.delete_my_transactions(p_from date default null, p_to date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_last_auth bigint;
  v_count     integer;
begin
  if v_uid is null then
    raise exception 'não autenticado' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'período inválido' using errcode = '22023';
  end if;

  select max((m ->> 'timestamp')::bigint)
    into v_last_auth
    from jsonb_array_elements(
           case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
         ) as m
   where (m ->> 'timestamp') ~ '^\d{1,12}$';

  if v_last_auth is null or v_last_auth < extract(epoch from now())::bigint - 300 then
    raise exception 'confirme a senha para excluir os lançamentos' using errcode = 'QF401';
  end if;

  delete from public.transactions
   where user_id = v_uid
     and (p_from is null or date >= p_from)
     and (p_to   is null or date <= p_to);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.delete_my_transactions(date, date) from public, anon;
grant execute on function public.delete_my_transactions(date, date) to authenticated;
