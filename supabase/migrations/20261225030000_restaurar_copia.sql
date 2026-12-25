-- Cópia de dados: o titular lê o próprio contador da IA (entra na cópia) e pode
-- repor, pela tela, o que falta a partir do arquivo baixado.
-- Nada existente é alterado: linha que já existe é ignorada, então repetir a
-- restauração não duplica. Histórico, folha, grupos, consentimentos e decisões
-- da IA ficam fora, porque são trilhas gravadas só pelo servidor.
begin;

grant select on public.ai_usage to authenticated;
create policy ai_usage_owner_select on public.ai_usage for select to authenticated
  using (user_id = (select auth.uid()));

create function public.restore_copy_rows(p_table text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_cols  text;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'login necessário' using errcode = 'QF401';
  end if;
  if not public.app_user_allowed() or not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if p_table is null or p_table not in (
    'accounts', 'credit_cards', 'categories', 'category_rules', 'budgets', 'goals', 'debts', 'assets',
    'recurring_tasks', 'transactions', 'recurring_execution_links', 'debt_payments', 'account_reconciliations',
    'ir_dependent_counts', 'score_history', 'challenges', 'shopping_lists', 'price_observations', 'nfce_tributos') then
    raise exception 'coleção não restaurável' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500
     or exists (select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r) <> 'object') then
    raise exception 'lote inválido' using errcode = '22023';
  end if;

  -- Só colunas que existem e que a pessoa poderia ter no arquivo. O dono é
  -- sempre quem está logado; datas do servidor e controles internos não entram.
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_catalog.pg_attribute a
   where a.attrelid = pg_catalog.to_regclass('public.' || p_table)
     and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attidentity = ''
     and a.attname not in ('user_id', 'created_at', 'updated_at', 'import_hash', 'idempotency_key')
     and exists (select 1 from jsonb_array_elements(p_rows) r where r ? a.attname);
  if v_cols is null then
    raise exception 'lote inválido' using errcode = '22023';
  end if;

  -- Estas duas referências não conferem o dono pela chave estrangeira.
  if p_table = 'debt_payments' and exists (
    select 1 from jsonb_populate_recordset(null::public.debt_payments, p_rows) p
     where not exists (select 1 from public.debts d where d.id = p.debt_id and d.user_id = v_uid)
        or (p.transaction_id is not null
            and not exists (select 1 from public.transactions t where t.id = p.transaction_id and t.user_id = v_uid))) then
    raise exception 'pagamento sem a dívida ou o lançamento correspondente' using errcode = '22023';
  end if;
  -- O comprovante fica na pasta de quem o anexou; de outra conta, não abriria.
  if p_table = 'transactions' then
    select jsonb_agg(case when r ->> 'receipt_path' like v_uid::text || '/%' then r else r || '{"receipt_path": null}' end)
      into p_rows from jsonb_array_elements(p_rows) r;
  end if;

  perform set_config('app.tx_origin', 'import', true);
  execute format(
    'insert into public.%1$I (user_id, %2$s) select $1, %2$s from jsonb_populate_recordset(null::public.%1$I, $2) on conflict do nothing',
    p_table, v_cols) using v_uid, p_rows;
  get diagnostics v_count = row_count;
  perform set_config('app.tx_origin', '', true);
  return v_count;
end;
$$;

revoke all on function public.restore_copy_rows(text, jsonb) from public, anon;
grant execute on function public.restore_copy_rows(text, jsonb) to authenticated;

commit;
