-- Executar apenas em PostgreSQL descartável, imediatamente antes da migration 37.
-- O rollback descarta tanto os dados sintéticos quanto o DDL ensaiado.
begin;

insert into auth.users (id) values ('00000000-0000-0000-0000-000000000b37');
insert into public.accounts (id, user_id, name, type, balance_cents, opening_date) values
  ('00000000-0000-0000-0000-000000001b37', '00000000-0000-0000-0000-000000000b37', 'Origem fictícia', 'corrente', 10000, '2026-02-01'),
  ('00000000-0000-0000-0000-000000002b37', '00000000-0000-0000-0000-000000000b37', 'Destino fictício', 'poupanca', 1000, '2026-02-10');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000b37';
set local request.jwt.claims = '{"aal":"aal2"}';

do $$
declare
  origem constant uuid := '00000000-0000-0000-0000-000000001b37';
  destino constant uuid := '00000000-0000-0000-0000-000000002b37';
begin
  perform public.create_transfer(origem, destino, 100, '2026-01-31', 'Anterior às aberturas', 'upgrade-37-anterior');
  perform public.create_transfer(origem, destino, 200, '2026-02-05', 'Entre as aberturas', 'upgrade-37-entre');
  perform public.create_transfer(origem, destino, 400, '2026-03-01', 'Futura', 'upgrade-37-futura');
  if (select balance_cents from public.cash_position('2026-02-28') where account_id = origem) is distinct from 9300
     or (select balance_cents from public.cash_position('2026-02-28') where account_id = destino) is distinct from 1700 then
    raise exception 'A fixture legada deveria antecipar o débito e o crédito futuros';
  end if;
end $$;

reset role;
\ir ../migrations/20261203000037_transferencia_datada.sql
set local role authenticated;

do $$
declare
  origem constant uuid := '00000000-0000-0000-0000-000000001b37';
  destino constant uuid := '00000000-0000-0000-0000-000000002b37';
begin
  if (select balance_cents from public.accounts where id = origem) is distinct from 9900
     or (select balance_cents from public.accounts where id = destino) is distinct from 1300 then
    raise exception 'O saldo de abertura deve incorporar a transferência somente onde a data já o abrangia';
  end if;
  if (select balance_cents from public.cash_position('2026-02-28') where account_id = origem) is distinct from 9700
     or (select balance_cents from public.cash_position('2026-02-28') where account_id = destino) is distinct from 1300 then
    raise exception 'A transferência futura deve ficar fora do caixa na véspera';
  end if;
  if (select balance_cents from public.cash_position('2026-03-01') where account_id = origem) is distinct from 9300
     or (select balance_cents from public.cash_position('2026-03-01') where account_id = destino) is distinct from 1700 then
    raise exception 'O débito e o crédito devem aparecer uma vez na data';
  end if;
  if (select count(*) from public.transactions where type = 'transferencia') <> 3 then
    raise exception 'O upgrade deve preservar os três lançamentos';
  end if;
end $$;

rollback;
\echo 'upgrade_transferencia_datada: OK'
