-- =============================================================================
-- Quantum Finance — preços da nota gravados de uma vez (Compras, C9)
--
-- Antes, cada item da nota era uma chamada: uma nota de 40 itens fazia 40
-- gravações, e repetir depois de uma resposta perdida duplicava o preço.
--
-- - Uma chamada para a nota inteira, com uma resposta por item, na mesma ordem:
--   gravado, ja_gravado (o mesmo id já entrou), limite ou invalido.
-- - O id de cada preço vem do aparelho: tentar de novo não duplica.
-- - Continua valendo o teto de 240 preços por hora. O que passar fica em
--   `limite` e pode ser enviado depois; o que coube está gravado.
-- - record_price_observation continua igual, para aparelhos ainda desatualizados.
-- =============================================================================
begin;

create function public.record_price_observations(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_row    jsonb;
  v_id     uuid;
  v_new    uuid;
  v_qty    text;
  v_left   integer;
  v_status text;
  v_out    jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'não autenticado' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'lote inválido' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 990 then
    raise exception 'lote inválido' using errcode = '22023';
  end if;

  -- mesma trava da gravação avulsa: o limite não é furado em paralelo
  perform pg_advisory_xact_lock(hashtextextended('price_observations:' || v_uid::text, 0));
  v_left := 240 - (select count(*) from public.price_observations
                    where user_id = v_uid and created_at > now() - interval '1 hour');

  for v_row in select value from jsonb_array_elements(p_rows) with ordinality order by ordinality loop
    begin
      v_id := (v_row->>'id')::uuid;
      if v_id is null then
        v_status := 'invalido';
      elsif exists (select 1 from public.price_observations where id = v_id and user_id = v_uid) then
        v_status := 'ja_gravado';
      elsif v_left <= 0 then
        v_status := 'limite';
      else
        v_qty := replace(btrim(coalesce(v_row->>'quantity', '')), ',', '.');
        if v_qty ~ '^\d+\.\d{4,}$' then
          v_qty := trim_scale(round(v_qty::numeric, 3))::text;
        end if;
        insert into public.price_observations
          (id, user_id, product_name, store, unit_price_cents, quantity, unit, observed_at)
        values
          (v_id, v_uid, btrim(v_row->>'product_name'), btrim(v_row->>'store'),
           (v_row->>'unit_price_cents')::bigint, v_qty, v_row->>'unit', (v_row->>'observed_at')::date)
        on conflict (id) do nothing
        returning id into v_new;
        if v_new is null then
          v_status := 'invalido'; -- id de outra pessoa: nada foi gravado
        else
          v_status := 'gravado';
          v_left := v_left - 1;
        end if;
      end if;
    exception when integrity_constraint_violation or data_exception then
      v_status := 'invalido'; -- só este item fica de fora
    end;
    v_out := v_out || to_jsonb(v_status);
  end loop;
  return v_out;
end;
$$;
revoke all on function public.record_price_observations(jsonb) from public, anon;
grant execute on function public.record_price_observations(jsonb) to authenticated;

commit;
