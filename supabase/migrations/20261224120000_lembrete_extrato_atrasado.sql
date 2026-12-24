-- Lembrete de extrato atrasado no celular, pelo mesmo envio do lembrete de
-- contas (push_outbox → função lembrete-contas). Para cada pessoa com aparelho
-- ligado, conta as contas e os cartões que já tiveram lançamento e estão há
-- mais de 7 dias sem lançamento novo (mesma regra do aviso da tela Hoje:
-- no cartão vale a última compra; lançamento futuro não conta). No máximo um
-- aviso por semana. O texto leva só quantidades, sem nomes nem valores.
begin;

create or replace function public.queue_stale_statement_reminders(
  p_today date default (now() at time zone 'America/Sao_Paulo')::date
)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_user     uuid;
  v_accounts int;
  v_cards    int;
  v_parts    text[];
  v_count    int := 0;
begin
  for v_user in
    select distinct p.user_id from public.push_tokens p
      join public.app_allowed_users a on a.user_id = p.user_id
  loop
    begin
      select count(*) into v_accounts
        from public.accounts a
        join lateral (
          select max(t.date) as last_date from public.transactions t
           where t.user_id = v_user and t.deleted_at is null and t.date <= p_today
             and a.id in (t.account_id, t.from_account_id, t.to_account_id)
        ) l on true
       where a.user_id = v_user and l.last_date is not null and p_today - l.last_date > 7;

      select count(*) into v_cards
        from public.credit_cards c
        join lateral (
          select max(t.date) as last_date from public.transactions t
           where t.user_id = v_user and t.deleted_at is null and t.date <= p_today
             and t.card_id = c.id and t.paid_invoice_month is null
        ) l on true
       where c.user_id = v_user and c.active is not false and l.last_date is not null and p_today - l.last_date > 7;

      if v_accounts + v_cards = 0 then continue; end if;
      v_parts := array_remove(array[
        case when v_accounts > 0 then v_accounts || case when v_accounts = 1 then ' conta' else ' contas' end end,
        case when v_cards > 0 then v_cards || case when v_cards = 1 then ' cartão' else ' cartões' end end
      ], null);
      insert into public.push_outbox (user_id, dedupe_key, title, body)
      values (
        v_user,
        'extrato-' || to_char(p_today, 'IYYY-IW'),
        'Extratos atrasados',
        array_to_string(v_parts, ' e ') || ' sem lançamento novo há mais de 7 dias. Importe os extratos para manter os números em dia.'
      )
      on conflict (user_id, dedupe_key) do nothing;
      if found then v_count := v_count + 1; end if;
    exception when others then
      raise warning 'lembrete de extrato não montado (sqlstate %)', sqlstate;
    end;
  end loop;
  if v_count > 0 then perform public.push_deliver(); end if;
  return v_count;
end;
$$;
revoke all on function public.queue_stale_statement_reminders(date) from public, anon, authenticated;

commit;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron indisponível (ambiente local) — agendamento ignorado';
    return;
  end if;
  create extension if not exists pg_cron;
  perform cron.schedule('qf-lembrete-extrato', '5 11 * * *', 'select public.queue_stale_statement_reminders()');
end $$;
