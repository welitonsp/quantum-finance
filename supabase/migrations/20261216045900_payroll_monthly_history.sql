-- P15: armazenamento mensal, gravação atômica e portabilidade da remuneração.
-- A janela de aplicação em ambiente hospedado é uma decisão separada do merge.
begin;
-- Cadastro confirmado de uma fonte, holerite mensal versionado e rubricas abertas.
-- A ficha anual compara fontes; não cria registros mensais. A primeira versão guarda apenas mensais regulares.
create table public.payroll_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 80 and label !~ '[[:cntrl:]]'),
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id, id)
);

create table public.payroll_monthly_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_id uuid not null,
  competence date not null check (extract(day from competence) = 1 and competence >= date '2000-01-01' and competence < date '2100-01-01'),
  revision integer not null check (revision > 0),
  -- Hash do conteúdo estruturado normalizado, não dos bytes do PDF.
  normalized_sha256 bytea not null check (octet_length(normalized_sha256) = 32),
  gross_cents bigint not null check (gross_cents between 0 and 9007199254740991),
  withheld_cents bigint not null check (withheld_cents between 0 and 9007199254740991),
  net_cents bigint not null check (net_cents >= 0),
  created_at timestamptz not null default clock_timestamp(),
  constraint payroll_monthly_arithmetic check (gross_cents - withheld_cents = net_cents),
  foreign key (user_id, source_id) references public.payroll_sources(user_id, id) on delete cascade,
  unique (user_id, id),
  unique (user_id, source_id, competence, revision),
  unique (user_id, source_id, competence, normalized_sha256)
);

create table public.payroll_rubric_entries (
  user_id uuid not null,
  record_id uuid not null,
  line_no integer not null check (line_no between 1 and 1000),
  nature text not null check (nature in ('earning', 'withholding')),
  code text not null check (char_length(code) between 1 and 40 and code = btrim(code) and code !~ '[[:cntrl:]]'),
  label text not null check (char_length(btrim(label)) between 1 and 200 and label !~ '[[:cntrl:]]'),
  amount_cents bigint not null check (amount_cents between 0 and 9007199254740991),
  -- Ausente = a revisar. Nunca deduzir a categoria pelo código novo.
  category text check (category is null or (char_length(btrim(category)) between 1 and 60 and category !~ '[[:cntrl:]]' and nature = 'withholding')),
  primary key (user_id, record_id, line_no),
  foreign key (user_id, record_id) references public.payroll_monthly_records(user_id, id) on delete cascade
);

alter table public.payroll_sources enable row level security;
alter table public.payroll_monthly_records enable row level security;
alter table public.payroll_rubric_entries enable row level security;
revoke all on table public.payroll_sources, public.payroll_monthly_records, public.payroll_rubric_entries from public, anon, authenticated;
-- Nenhuma escrita direta do navegador. A RPC valida sessão, consentimento, revisão e somas.
grant select on table public.payroll_sources, public.payroll_monthly_records, public.payroll_rubric_entries to authenticated;

create policy payroll_sources_read on public.payroll_sources for select to authenticated
  using (user_id = (select auth.uid()));
create policy payroll_monthly_read on public.payroll_monthly_records for select to authenticated
  using (user_id = (select auth.uid()));
create policy payroll_rubrics_read on public.payroll_rubric_entries for select to authenticated
  using (user_id = (select auth.uid()));

-- Uma nova política permissiva não pode dispensar o segundo fator.
create policy payroll_sources_mfa on public.payroll_sources
  as restrictive for all to authenticated
  using ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'))
  with check ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'));
create policy payroll_monthly_records_mfa on public.payroll_monthly_records
  as restrictive for all to authenticated
  using ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'))
  with check ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'));
create policy payroll_rubric_entries_mfa on public.payroll_rubric_entries
  as restrictive for all to authenticated
  using ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'))
  with check ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'));
create unique index payroll_sources_label_unique on public.payroll_sources (user_id, lower(label));

-- Bloqueio no servidor desde a primeira implantação. Não depende do botão.
create table public.payroll_write_control (
  singleton boolean primary key check (singleton),
  enabled boolean not null default false
);
alter table public.payroll_write_control enable row level security;
revoke all on public.payroll_write_control from public, anon, authenticated;
do $$
begin
  if exists(select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all on public.payroll_write_control from service_role';
  end if;
end $$;
create policy payroll_write_control_mfa on public.payroll_write_control
  as restrictive for all to authenticated
  using ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'))
  with check ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'));
insert into public.payroll_write_control(singleton,enabled) values (true,false);

-- Controle da versão da cópia, sem acesso direto de clientes.
create table public.payroll_portability_versions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version uuid not null
);
alter table public.payroll_portability_versions enable row level security;
create policy payroll_portability_versions_mfa on public.payroll_portability_versions
  as restrictive for all to authenticated
  using ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'))
  with check ((select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'));
revoke all on public.payroll_portability_versions from public, anon, authenticated;

create function public.current_payroll_copy_version()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select v.version from public.payroll_portability_versions v
   where v.user_id = auth.uid() and auth.jwt() ->> 'aal' = 'aal2';
$$;
revoke all on function public.current_payroll_copy_version() from public, anon, authenticated;
grant execute on function public.current_payroll_copy_version() to authenticated;

create function public.confirm_payroll_source(p_label text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_label text := pg_catalog.btrim(p_label);
  v_id uuid;
begin
  if v_uid is null or coalesce(auth.jwt() ->> 'aal','') <> 'aal2' then
    raise exception using errcode = '42501', message = 'payroll_session_required';
  end if;
  if v_label is null or pg_catalog.char_length(v_label) not between 1 and 80 or v_label ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'payroll_source_invalid';
  end if;
  insert into public.payroll_sources(user_id,label) values (v_uid,v_label)
    on conflict (user_id, lower(label)) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.payroll_sources where user_id = v_uid and lower(label) = lower(v_label);
  end if;
  return v_id;
end;
$$;

create function public.save_confirmed_monthly_payroll(
  p_source_id uuid, p_competence date, p_gross_cents bigint, p_withheld_cents bigint, p_net_cents bigint,
  p_rubrics jsonb, p_confirmed boolean, p_expected_revision_id uuid default null
)
returns table(result text, record_id uuid, revision integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing_id uuid;
  v_existing_revision integer;
  v_current_id uuid;
  v_current_revision integer;
  v_rubric jsonb;
  v_amount bigint;
  v_gross numeric := 0;
  v_withheld numeric := 0;
  v_signature bytea;
  v_id uuid;
  v_revision integer;
begin
  if v_uid is null or coalesce(auth.jwt() ->> 'aal','') <> 'aal2' then
    raise exception using errcode = '42501', message = 'payroll_session_required';
  end if;
  if p_confirmed is distinct from true or p_competence is null
    or p_competence < date '2000-01-01' or p_competence >= date '2100-01-01' or extract(day from p_competence) <> 1
    or p_gross_cents is null or p_gross_cents not between 0 and 9007199254740991
    or p_withheld_cents is null or p_withheld_cents not between 0 and 9007199254740991
    or p_net_cents is null or p_net_cents < 0 or p_gross_cents - p_withheld_cents <> p_net_cents
    or p_rubrics is null or pg_catalog.jsonb_typeof(p_rubrics) <> 'array'
    or pg_catalog.octet_length(p_rubrics::text) > 320000
  then
    raise exception using errcode = '22023', message = 'payroll_invalid_input';
  end if;
  if pg_catalog.jsonb_array_length(p_rubrics) not between 1 and 1000 then
    raise exception using errcode = '22023', message = 'payroll_invalid_rows';
  end if;

  for v_rubric in select x.value from pg_catalog.jsonb_array_elements(p_rubrics) as x(value) loop
    if pg_catalog.jsonb_typeof(v_rubric) <> 'object'
      or not (v_rubric ?& array['code','label','nature','amount_cents'])
      or (v_rubric - array['code','label','nature','amount_cents']) <> '{}'::jsonb
      or pg_catalog.jsonb_typeof(v_rubric -> 'code') <> 'string'
      or pg_catalog.jsonb_typeof(v_rubric -> 'label') <> 'string'
      or pg_catalog.jsonb_typeof(v_rubric -> 'nature') <> 'string'
      or pg_catalog.jsonb_typeof(v_rubric -> 'amount_cents') <> 'number'
      or pg_catalog.char_length(pg_catalog.btrim(v_rubric ->> 'code')) not between 1 and 40
      or pg_catalog.char_length(pg_catalog.btrim(v_rubric ->> 'label')) not between 1 and 200
      or v_rubric ->> 'code' ~ '[[:cntrl:]]'
      or v_rubric ->> 'label' ~ '[[:cntrl:]]'
      or v_rubric ->> 'nature' not in ('earning','withholding')
      or v_rubric ->> 'amount_cents' !~ '^[0-9]{1,16}$'
    then
      raise exception using errcode = '22023', message = 'payroll_invalid_rows';
    end if;
    v_amount := (v_rubric ->> 'amount_cents')::bigint;
    if v_amount > 9007199254740991 then
      raise exception using errcode = '22023', message = 'payroll_invalid_rows';
    end if;
    if v_rubric ->> 'nature' = 'earning' then v_gross := v_gross + v_amount;
    else v_withheld := v_withheld + v_amount; end if;
  end loop;
  if v_gross <> p_gross_cents or v_withheld <> p_withheld_cents then
    raise exception using errcode = '22023', message = 'payroll_totals_mismatch';
  end if;

  -- Serializa as revisões da mesma fonte; nunca escolhe titular pelo cliente.
  perform 1 from public.payroll_sources s where s.user_id = v_uid and s.id = p_source_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'payroll_source_unavailable';
  end if;

  -- A assinatura considera o multiconjunto de rubricas, preservando linhas repetidas
  -- e aceitando reenvio idêntico em outra ordem. Não armazena o PDF.
  select pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_array(pg_catalog.btrim(x.value ->> 'code'),pg_catalog.btrim(x.value ->> 'label'),
      x.value ->> 'nature',(x.value ->> 'amount_cents')::bigint)
    order by pg_catalog.btrim(x.value ->> 'code') collate "C",
      pg_catalog.btrim(x.value ->> 'label') collate "C", x.value ->> 'nature', (x.value ->> 'amount_cents')::bigint
  )::text,'UTF8')) into v_signature from pg_catalog.jsonb_array_elements(p_rubrics) as x(value);

  select z.id,z.revision into v_existing_id,v_existing_revision
  from public.payroll_monthly_records z
  where z.user_id=v_uid and z.source_id=p_source_id and z.competence=p_competence and z.normalized_sha256=v_signature;
  if found then
    return query select 'already_saved'::text,v_existing_id,v_existing_revision;
    return;
  end if;
  select z.id,z.revision into v_current_id,v_current_revision
  from public.payroll_monthly_records z where z.user_id=v_uid and z.source_id=p_source_id and z.competence=p_competence
  order by z.revision desc limit 1;
  if v_current_id is distinct from p_expected_revision_id then
    return query select 'review_revision'::text,v_current_id,v_current_revision;
    return;
  end if;

  v_revision := coalesce(v_current_revision,0)+1;
  insert into public.payroll_monthly_records(user_id,source_id,competence,revision,normalized_sha256,gross_cents,withheld_cents,net_cents)
    values (v_uid,p_source_id,p_competence,v_revision,v_signature,p_gross_cents,p_withheld_cents,p_net_cents)
    returning id into v_id;
  insert into public.payroll_rubric_entries(user_id,record_id,line_no,nature,code,label,amount_cents)
    select v_uid,v_id,x.ordinality::integer,x.value ->> 'nature',pg_catalog.btrim(x.value ->> 'code'),
      pg_catalog.btrim(x.value ->> 'label'),(x.value ->> 'amount_cents')::bigint
    from pg_catalog.jsonb_array_elements(p_rubrics) with ordinality as x(value,ordinality);
  return query select 'saved'::text,v_id,v_revision;
end;
$$;
revoke all on function public.confirm_payroll_source(text) from public, anon, authenticated;
revoke all on function public.save_confirmed_monthly_payroll(uuid,date,bigint,bigint,bigint,jsonb,boolean,uuid) from public, anon, authenticated;
grant execute on function public.confirm_payroll_source(text) to authenticated;
grant execute on function public.save_confirmed_monthly_payroll(uuid,date,bigint,bigint,bigint,jsonb,boolean,uuid) to authenticated;
create function public.save_my_monthly_payroll(
  p_expected_user_id uuid, p_source_label text, p_competence date, p_gross_cents bigint, p_withheld_cents bigint, p_net_cents bigint,
  p_rubrics jsonb, p_confirmed boolean, p_expected_revision_id uuid default null
)
returns table(result text, record_id uuid, revision integer)
language plpgsql security definer set search_path = ''
as $$
declare v_source uuid;
declare v_saved record;
declare v_write_enabled boolean;
declare v_label text := pg_catalog.btrim(p_source_label);
begin
  -- Vincula a confirmação da tela ao titular efetivo da requisição, inclusive
  -- se a sessão mudar entre a conferência no cliente e a chamada da RPC.
  if auth.uid() is null or auth.uid() is distinct from p_expected_user_id
     or coalesce(auth.jwt() ->> 'aal','') <> 'aal2' then
    raise exception using errcode = '42501', message = 'payroll_session_required';
  end if;
  -- Mesmo lock da remoção da conta. Protege inclusive a primeira folha.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qf-payroll/' || auth.uid()::text,0));
  -- FOR SHARE mantém a decisão até o commit; uma desativação espera
  -- gravações em curso, sem serializar gravações de titulares diferentes.
  select c.enabled into v_write_enabled from public.payroll_write_control c where c.singleton for share;
  if v_write_enabled is distinct from true then
    raise exception using errcode = 'QF503', message = 'payroll_write_disabled';
  end if;
  -- Erro em rubrica/totais desfaz também a fonte nova.
  if p_expected_revision_id is not null then
    select id into v_source from public.payroll_sources where user_id = auth.uid() and lower(label) = lower(v_label);
    if not found then
      return query select 'review_revision'::text, null::uuid, null::integer;
      return;
    end if;
  else
    v_source := public.confirm_payroll_source(p_source_label);
  end if;
  select s.result,s.record_id,s.revision into strict v_saved
    from public.save_confirmed_monthly_payroll(v_source,p_competence,p_gross_cents,p_withheld_cents,
      p_net_cents,p_rubrics,p_confirmed,p_expected_revision_id) s;
  if v_saved.result = 'saved' then
    insert into public.payroll_portability_versions(user_id,version)
     values (auth.uid(),pg_catalog.gen_random_uuid())
     on conflict(user_id) do update set version = excluded.version;
  end if;
  return query select v_saved.result,v_saved.record_id,v_saved.revision;
end;
$$;
revoke all on function public.confirm_payroll_source(text) from public, anon, authenticated;
revoke all on function public.save_confirmed_monthly_payroll(uuid,date,bigint,bigint,bigint,jsonb,boolean,uuid) from public, anon, authenticated;
revoke all on function public.save_my_monthly_payroll(uuid,text,date,bigint,bigint,bigint,jsonb,boolean,uuid) from public, anon, authenticated;
grant execute on function public.save_my_monthly_payroll(uuid,text,date,bigint,bigint,bigint,jsonb,boolean,uuid) to authenticated;

-- Um snapshot das três coleções, sem PDF, titular ou assinatura interna.
-- O limite falha em vez de entregar cópia parcial; futura paginação exigirá versão/snapshot.
create function public.export_my_payroll(p_expected_user_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare v_uid uuid := auth.uid();
declare v_result jsonb;
begin
  if v_uid is null or v_uid is distinct from p_expected_user_id or coalesce(auth.jwt() ->> 'aal','') <> 'aal2' then
    raise exception using errcode = '42501', message = 'payroll_session_required';
  end if;
  if (select count(*) from public.payroll_rubric_entries e where e.user_id = v_uid) > 16000 then
    raise exception using errcode = '54000', message = 'payroll_export_too_large';
  end if;
  select jsonb_build_object(
    'copy_version',public.current_payroll_copy_version(),
    'payroll_sources',coalesce((select jsonb_agg(to_jsonb(s)-'user_id' order by s.id)
      from public.payroll_sources s where s.user_id = v_uid),'[]'::jsonb),
    'payroll_monthly_records',coalesce((select jsonb_agg(to_jsonb(h)-array['user_id','normalized_sha256']
        order by h.competence,h.revision,h.id)
      from public.payroll_monthly_records h where h.user_id = v_uid),'[]'::jsonb),
    'payroll_rubric_entries',coalesce((select jsonb_agg(to_jsonb(e)-'user_id' order by e.record_id,e.line_no)
      from public.payroll_rubric_entries e where e.user_id = v_uid),'[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.export_my_payroll(uuid) from public, anon, authenticated;
grant execute on function public.export_my_payroll(uuid) to authenticated;
commit;
