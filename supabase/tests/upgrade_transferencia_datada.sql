-- Executar apenas em PostgreSQL descartável, imediatamente antes da migration 37.
-- O rollback descarta tanto os dados sintéticos quanto o DDL ensaiado.
begin;

\ir transferencia_legada_fixture.sql

-- Calcula o resultado esperado ainda na base legada, por conta. Calcula cada
-- lado separadamente porque a data de abertura pode diferir entre as contas.
create temporary table expected_transfer_openings on commit drop as
select a.id, a.opening_date,
       a.balance_cents
       + coalesce(sum(t.value_cents) filter (where t.from_account_id = a.id), 0)
       - coalesce(sum(t.value_cents) filter (where t.to_account_id = a.id), 0) as expected_cents
from public.accounts a
left join public.transactions t
  on t.user_id = a.user_id
 and t.type = 'transferencia'
 and t.deleted_at is null
 and t.date > a.opening_date
 and a.id in (t.from_account_id, t.to_account_id)
group by a.id, a.opening_date, a.balance_cents;

create function pg_temp.transfer_opening_mismatches()
returns bigint
language sql
stable
as $$
  select count(*)
  from pg_temp.expected_transfer_openings expected
  full join public.accounts actual using (id)
  where expected.id is null or actual.id is null
     or expected.opening_date is distinct from actual.opening_date
     or expected.expected_cents is distinct from actual.balance_cents;
$$;

\ir ../migrations/20261203000037_transferencia_datada.sql

do $$
declare
  total_before numeric;
begin
  if (select count(*) from pg_temp.expected_transfer_openings) <> 3
     or pg_temp.transfer_opening_mismatches() <> 0 then
    raise exception 'A conferência por conta deve aprovar os três saldos de abertura';
  end if;

  select sum(balance_cents) into total_before from public.accounts;
  begin
    -- Controle negativo: dois desvios opostos de um centavo mantêm a soma.
    update public.accounts
       set balance_cents = balance_cents + case
         when id = '00000000-0000-0000-0000-000000001b37' then 1 else -1 end
     where id in ('00000000-0000-0000-0000-000000001b37', '00000000-0000-0000-0000-000000002b37');
    if (select sum(balance_cents) from public.accounts) is distinct from total_before
       or pg_temp.transfer_opening_mismatches() <> 2 then
      raise exception 'A conferência deve detectar dois desvios que se anulam no total';
    end if;
    raise sqlstate 'QF083';
  exception when sqlstate 'QF083' then null;
  end;
  if pg_temp.transfer_opening_mismatches() <> 0 then
    raise exception 'O controle negativo deve ser revertido antes dos próximos testes';
  end if;
end $$;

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
