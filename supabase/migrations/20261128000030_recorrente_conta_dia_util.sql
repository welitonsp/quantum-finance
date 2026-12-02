-- =============================================================================
-- Quantum Finance — recorrentes com conta e ajuste para dia útil
--
-- * recurring_tasks.account_id: a conta de onde a recorrente sai (ou onde
--   entra). O lançamento automático passa a levar essa conta, então o saldo de
--   caixa da conta (cash_position) se mexe. FK composta com user_id, como em
--   transactions: só conta do próprio dono; apagar a conta zera o campo.
-- * recurring_tasks.business_day_rule: o que fazer quando o vencimento cai em
--   sábado, domingo ou feriado nacional.
--     'nenhum'    — mantém a data (padrão; comportamento de antes).
--     'postergar' — próximo dia útil; se isso virar o mês, o dia útil anterior
--                   (convenção "modified following": boleto, aluguel).
--     'antecipar' — dia útil anterior; se isso voltar um mês, o próximo dia
--                   útil (convenção "modified preceding": salário).
--   Com as duas convenções a data fica sempre no mês da competência, então o
--   controle por last_executed_month segue valendo.
-- * Feriados nacionais: fixos (Lei 662/1949, 6.802/1980, 14.759/2023 —
--   Consciência Negra desde 2024) e móveis bancários (Carnaval segunda e terça,
--   Sexta-feira Santa, Corpus Christi). Feriados estaduais e municipais ficam
--   de fora.
--
-- run_due_recurring_tasks: mesmo corpo da 0026, com a data de vencimento
-- calculada por recurring_due_date e a conta no lançamento. Sem DROP.
-- =============================================================================

alter table public.recurring_tasks
  add column if not exists account_id uuid,
  add column if not exists business_day_rule text not null default 'nenhum';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'recurring_tasks_business_day_rule_check') then
    alter table public.recurring_tasks
      add constraint recurring_tasks_business_day_rule_check
      check (business_day_rule in ('nenhum', 'antecipar', 'postergar'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'recurring_tasks_account_fk') then
    alter table public.recurring_tasks
      add constraint recurring_tasks_account_fk
      foreign key (account_id, user_id) references public.accounts (id, user_id)
      on delete set null (account_id);
  end if;
end $$;

create index if not exists recurring_tasks_account_idx
  on public.recurring_tasks (account_id) where account_id is not null;

-- Domingo de Páscoa (algoritmo gregoriano anônimo / Meeus).
create or replace function public.pascoa(p_year int)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  a int := p_year % 19;
  b int := p_year / 100;
  c int := p_year % 100;
  d int := b / 4;
  e int := b % 4;
  f int := (b + 8) / 25;
  g int := (b - f + 1) / 3;
  h int := (19 * a + b - d - g + 15) % 30;
  i int := c / 4;
  k int := c % 4;
  l int := (32 + 2 * e + 2 * i - h - k) % 7;
  m int := (a + 11 * h + 22 * l) / 451;
  v_month int := (h + l - 7 * m + 114) / 31;
  v_day   int := ((h + l - 7 * m + 114) % 31) + 1;
begin
  return make_date(p_year, v_month, v_day);
end;
$$;

create or replace function public.feriado_nacional(p_date date)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_year   int  := extract(year from p_date)::int;
  v_md     text := to_char(p_date, 'MM-DD');
  v_pascoa date := public.pascoa(v_year);
begin
  if v_md in ('01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25') then
    return true;
  end if;
  if v_md = '11-20' and v_year >= 2024 then
    return true;
  end if;
  return p_date in (v_pascoa - 48, v_pascoa - 47, v_pascoa - 2, v_pascoa + 60);
end;
$$;

create or replace function public.dia_util(p_date date)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select extract(isodow from p_date) < 6 and not public.feriado_nacional(p_date);
$$;

create or replace function public.ajustar_dia_util(p_date date, p_rule text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_step int;
  v_d    date;
begin
  if p_date is null or p_rule is null or p_rule = 'nenhum' or public.dia_util(p_date) then
    return p_date;
  end if;
  if p_rule not in ('antecipar', 'postergar') then
    raise exception 'regra de dia útil inválida' using errcode = '22023';
  end if;
  v_step := case when p_rule = 'postergar' then 1 else -1 end;
  v_d := p_date;
  loop
    v_d := v_d + v_step;
    exit when public.dia_util(v_d);
  end loop;
  if date_trunc('month', v_d) = date_trunc('month', p_date) then
    return v_d;
  end if;
  -- virou o mês: vai para o outro lado
  v_d := p_date;
  loop
    v_d := v_d - v_step;
    exit when public.dia_util(v_d);
  end loop;
  return v_d;
end;
$$;

-- Vencimento da recorrente no mês de p_month_start: dia limitado ao fim do mês
-- (31 → 28/29/30) e depois ajustado para dia útil pela regra.
create or replace function public.recurring_due_date(p_due_day int, p_rule text, p_month_start date)
returns date
language sql
immutable
set search_path = ''
as $$
  select public.ajustar_dia_util(
    make_date(
      extract(year from p_month_start)::int,
      extract(month from p_month_start)::int,
      least(p_due_day, extract(day from (date_trunc('month', p_month_start) + interval '1 month - 1 day'))::int)
    ),
    p_rule
  );
$$;

revoke all on function public.pascoa(int)                          from public, anon;
revoke all on function public.feriado_nacional(date)                from public, anon;
revoke all on function public.dia_util(date)                        from public, anon;
revoke all on function public.ajustar_dia_util(date, text)          from public, anon;
revoke all on function public.recurring_due_date(int, text, date)   from public, anon;
grant execute on function public.pascoa(int)                        to authenticated;
grant execute on function public.feriado_nacional(date)             to authenticated;
grant execute on function public.dia_util(date)                     to authenticated;
grant execute on function public.ajustar_dia_util(date, text)       to authenticated;
grant execute on function public.recurring_due_date(int, text, date) to authenticated;

create or replace function public.run_due_recurring_tasks(
  p_today date default (now() at time zone 'America/Sao_Paulo')::date
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month       text := to_char(p_today, 'YYYY-MM');
  v_month_start date := date_trunc('month', p_today)::date;
  v_task        record;
  v_due         date;
  v_count       int := 0;
begin
  for v_task in
    select id from public.recurring_tasks
     where active
       and (last_executed_month is null or last_executed_month < v_month)
       and public.recurring_due_date(due_day, business_day_rule, v_month_start) <= p_today
       and (frequency = 'mensal' or (frequency = 'anual' and due_month = extract(month from p_today)))
  loop
    begin
      -- relê com trava: duas execuções simultâneas não lançam em dobro
      select * into v_task from public.recurring_tasks
       where id = v_task.id and active
         and (last_executed_month is null or last_executed_month < v_month)
       for update skip locked;
      if not found then
        continue;
      end if;
      v_due := public.recurring_due_date(v_task.due_day, v_task.business_day_rule, v_month_start);

      perform set_config('app.tx_origin', 'system', true);
      insert into public.transactions (user_id, description, value_cents, type, category, date, is_recurring, account_id)
      values (v_task.user_id, v_task.description, v_task.value_cents, v_task.type, v_task.category, v_due, true, v_task.account_id);
      update public.recurring_tasks set last_executed_month = v_month where id = v_task.id;
      perform set_config('app.tx_origin', '', true);
      v_count := v_count + 1;
    exception when others then
      -- uma tarefa com problema não impede as outras; nada do usuário vai para o log
      perform set_config('app.tx_origin', '', true);
      raise warning 'recorrente não lançada (sqlstate %)', sqlstate;
    end;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.run_due_recurring_tasks(date) from public, anon, authenticated;
