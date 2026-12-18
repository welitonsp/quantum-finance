-- =============================================================================
-- Quantum Finance — observação e comprovante no lançamento
--
-- Só adiciona: 2 colunas opcionais em transactions, 1 bucket privado de
-- Storage e as políticas dele. Nada é apagado nem reescrito.
--   notes         texto livre da pessoa (até 500 caracteres).
--   receipt_path  caminho do arquivo no bucket "comprovantes"; sempre começa
--                 pelo id da própria conta.
-- Bucket "comprovantes": privado, até 2 MB por arquivo, só imagem (JPG, PNG,
-- WebP) e PDF. Cabe com folga no plano grátis do Supabase (1 GB).
-- As políticas do Storage repetem a trava do app: dono do arquivo, conta
-- liberada (app_user_allowed) e verificação em duas etapas (mfa_ok).
-- Em Postgres sem Storage (CI de RLS), a parte do bucket é pulada.
-- Reverter: as colunas podem ficar (nulas não mudam nada); o bucket só pode
-- ser removido vazio.
-- =============================================================================

alter table public.transactions
  add column if not exists notes text,
  add column if not exists receipt_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_notes_len') then
    alter table public.transactions
      add constraint transactions_notes_len check (notes is null or char_length(notes) <= 500);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'transactions_receipt_path_ok') then
    alter table public.transactions
      add constraint transactions_receipt_path_ok check (
        receipt_path is null or (
          char_length(receipt_path) <= 300
          and receipt_path !~ '\.\.'
          and receipt_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._/-]+$'
          and split_part(receipt_path, '/', 1) = user_id::text
        )
      );
  end if;
end $$;

do $storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'Storage ausente: bucket de comprovantes não criado';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('comprovantes', 'comprovantes', false, 2097152,
          array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do nothing;

  execute $p$drop policy if exists comprovantes_select on storage.objects$p$;
  execute $p$drop policy if exists comprovantes_insert on storage.objects$p$;
  execute $p$drop policy if exists comprovantes_update on storage.objects$p$;
  execute $p$drop policy if exists comprovantes_delete on storage.objects$p$;

  execute $p$
    create policy comprovantes_select on storage.objects for select to authenticated
    using (bucket_id = 'comprovantes'
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and public.app_user_allowed() and public.mfa_ok())
  $p$;
  execute $p$
    create policy comprovantes_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'comprovantes'
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and public.app_user_allowed() and public.mfa_ok())
  $p$;
  execute $p$
    create policy comprovantes_update on storage.objects for update to authenticated
    using (bucket_id = 'comprovantes'
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and public.app_user_allowed() and public.mfa_ok())
    with check (bucket_id = 'comprovantes'
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and public.app_user_allowed() and public.mfa_ok())
  $p$;
  execute $p$
    create policy comprovantes_delete on storage.objects for delete to authenticated
    using (bucket_id = 'comprovantes'
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and public.app_user_allowed() and public.mfa_ok())
  $p$;
end $storage$;
