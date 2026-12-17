-- =============================================================================
-- Quantum Finance — renomear e excluir categorias do usuário
--
-- Duas RPCs, cada uma atômica (tudo ou nada):
--   • rename_category(id, novo nome, nome normalizado): renomeia a categoria e
--     leva o novo nome para tudo que a usa — lançamentos, recorrentes, regras de
--     categorização, desafios e orçamentos.
--   • delete_category(id, mover para): desativa a categoria (is_active = false;
--     nada é apagado) e move tudo que a usa para a categoria escolhida.
--
-- Só categorias criadas pelo usuário (is_default = false). As categorias padrão
-- vivem no app e têm significado no servidor (ex.: "Investimento" fica fora dos
-- totais), então não passam por aqui.
--
-- Lançamentos mudam com origem 'bulk' → histórico BULK_UPDATE, como a edição em
-- lote. Orçamentos têm um por mês e categoria: se o destino já tem orçamento no
-- mesmo mês, o do nome antigo fica como está (não se soma nem se apaga).
--
-- security invoker: RLS "só o dono" + MFA (aal2) valem para cada escrita.
-- Aditiva: só cria funções. Sem DROP, sem ALTER de tabela.
-- =============================================================================

create or replace function public.category_move_references(p_from text, p_to text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_tx   integer;
  v_rec  integer;
  v_rule integer;
  v_chal integer;
  v_bud  integer;
begin
  if v_uid is null then
    raise exception 'não autenticado' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_to, ''))) not between 1 and 80 then
    raise exception 'categoria de destino inválida' using errcode = '22023';
  end if;

  perform set_config('app.tx_origin', 'bulk', true);
  update public.transactions set category = p_to
   where user_id = v_uid and category = p_from;
  get diagnostics v_tx = row_count;
  perform set_config('app.tx_origin', '', true);

  update public.recurring_tasks set category = p_to where user_id = v_uid and category = p_from;
  get diagnostics v_rec = row_count;
  update public.category_rules set category = p_to where user_id = v_uid and category = p_from;
  get diagnostics v_rule = row_count;
  update public.challenges set category = p_to where user_id = v_uid and category = p_from;
  get diagnostics v_chal = row_count;
  update public.budgets b set category = p_to
   where b.user_id = v_uid and b.category = p_from
     and not exists (select 1 from public.budgets d
                      where d.user_id = v_uid and d.month = b.month and d.category = p_to);
  get diagnostics v_bud = row_count;

  return jsonb_build_object('transactions', v_tx, 'recurring', v_rec, 'rules', v_rule,
                            'challenges', v_chal, 'budgets', v_bud);
end;
$$;

-- Auxiliar das duas RPCs abaixo (security invoker: chamá-la direto não dá mais
-- poder do que um UPDATE do próprio usuário; o app não a usa sozinha).
revoke all on function public.category_move_references(text, text) from public, anon;
grant execute on function public.category_move_references(text, text) to authenticated;

create or replace function public.rename_category(
  p_id              uuid,
  p_name            text,
  p_normalized_name text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_old  text;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_norm text := btrim(coalesce(p_normalized_name, ''));
begin
  if v_uid is null then
    raise exception 'não autenticado' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 60 or v_name ~ '[[:cntrl:]]' then
    raise exception 'nome inválido' using errcode = '22023';
  end if;
  if char_length(v_norm) not between 1 and 80 then
    raise exception 'nome normalizado inválido' using errcode = '22023';
  end if;

  select name into v_old from public.categories
   where id = p_id and user_id = v_uid and is_default = false and is_active
   for update;
  if v_old is null then
    raise exception 'categoria não encontrada' using errcode = 'P0002';
  end if;
  if v_old = v_name then
    return jsonb_build_object('transactions', 0, 'recurring', 0, 'rules', 0, 'challenges', 0, 'budgets', 0);
  end if;

  -- unique (user_id, normalized_name) recusa nome repetido com 23505
  update public.categories set name = v_name, normalized_name = v_norm where id = p_id;

  return public.category_move_references(v_old, v_name);
end;
$$;

revoke all on function public.rename_category(uuid, text, text) from public, anon;
grant execute on function public.rename_category(uuid, text, text) to authenticated;

create or replace function public.delete_category(p_id uuid, p_move_to text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_old text;
  v_to  text := btrim(coalesce(p_move_to, ''));
begin
  if v_uid is null then
    raise exception 'não autenticado' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501';
  end if;
  if char_length(v_to) not between 1 and 80 or v_to ~ '[[:cntrl:]]' then
    raise exception 'categoria de destino inválida' using errcode = '22023';
  end if;

  select name into v_old from public.categories
   where id = p_id and user_id = v_uid and is_default = false and is_active
   for update;
  if v_old is null then
    raise exception 'categoria não encontrada' using errcode = 'P0002';
  end if;
  if v_old = v_to then
    raise exception 'escolha outra categoria de destino' using errcode = '22023';
  end if;

  update public.categories set is_active = false where id = p_id;

  return public.category_move_references(v_old, v_to);
end;
$$;

revoke all on function public.delete_category(uuid, text) from public, anon;
grant execute on function public.delete_category(uuid, text) to authenticated;
