-- Itens das listas de compras: o banco recusa item inválido.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_itens_das_compras.sql
\set QUIET on
begin;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000e1');
create function pg_temp.login(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, true);
$$;
grant execute on function pg_temp.login(text) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.login('00000000-0000-0000-0000-0000000000e1') \g /dev/null

-- item válido entra (e um item marcado com valores reais também)
insert into public.shopping_lists (id, name, items) values
  ('60000000-0000-0000-0000-000000000001', 'Feira',
   '[{"id":"a","productName":"Arroz","quantity":"2","unit":"kg","estimatedUnitPriceCents":1250,"estimatedTotalCents":2500,"checked":false,"createdAt":"2026-12-03T10:00:00.000Z","store":"Atacadão"},
     {"id":"b","productName":"Leite","quantity":"1,5","unit":"L","estimatedUnitPriceCents":500,"estimatedTotalCents":750,"checked":true,"createdAt":"2026-12-03T10:00:00.000Z","checkedAt":"2026-12-03T11:00:00.000Z","actualUnitPriceCents":480,"actualTotalCents":720}]');

do $$
declare
  v_bad text[] := array[
    '[{"id":"x","productName":"   ","quantity":"1","unit":"un","estimatedUnitPriceCents":1,"estimatedTotalCents":1,"checked":false,"createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"abc","unit":"un","estimatedUnitPriceCents":1,"estimatedTotalCents":1,"checked":false,"createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"0","unit":"un","estimatedUnitPriceCents":1,"estimatedTotalCents":1,"checked":false,"createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"-1","unit":"un","estimatedUnitPriceCents":1,"estimatedTotalCents":1,"checked":false,"createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"1","unit":"ton","estimatedUnitPriceCents":1,"estimatedTotalCents":1,"checked":false,"createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"1","unit":"un","estimatedUnitPriceCents":-5,"estimatedTotalCents":1,"checked":false,"createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"1","unit":"un","estimatedUnitPriceCents":1.5,"estimatedTotalCents":1,"checked":false,"createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"1","unit":"un","estimatedUnitPriceCents":"1","estimatedTotalCents":1,"checked":false,"createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"1","unit":"un","estimatedTotalCents":1,"checked":false,"createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"1","unit":"un","estimatedUnitPriceCents":1,"estimatedTotalCents":1,"checked":"sim","createdAt":"t"}]',
    '[{"id":"x","productName":"A","quantity":"1","unit":"un","estimatedUnitPriceCents":1,"estimatedTotalCents":1,"checked":false,"createdAt":"t","extra":1}]',
    '["texto"]'
  ];
  v_item text;
begin
  foreach v_item in array v_bad loop
    begin
      update public.shopping_lists set items = v_item::jsonb where id = '60000000-0000-0000-0000-000000000001';
      raise exception 'FALHA: item inválido aceito: %', v_item;
    exception when check_violation then null;
    end;
  end loop;
  if (select jsonb_array_length(items) from public.shopping_lists where id = '60000000-0000-0000-0000-000000000001') <> 2 then
    raise exception 'FALHA: itens válidos perdidos';
  end if;
  -- lista vazia continua valendo
  update public.shopping_lists set items = '[]' where id = '60000000-0000-0000-0000-000000000001';
end $$;

rollback;
\echo 'rls_itens_das_compras: OK'
