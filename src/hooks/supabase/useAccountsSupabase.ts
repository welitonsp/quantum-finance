import { TEST_MANUAL_CASH } from '../../shared/config/manualCashReview';
// Contas no Supabase (tabela public.accounts, RLS por auth.uid()).
// balance_cents é o saldo de ABERTURA em opening_date. O saldo de hoje de cada
// conta vem da função cash_position (abertura + lançamentos até hoje) e é o que
// o app mostra em `balance`; a abertura fica em `openingBalance`.
// O histórico append-only (account_history) é gravado por trigger no banco,
// na mesma transação do INSERT/UPDATE/DELETE — o cliente não escreve histórico.
import { useState, useEffect, useCallback, useRef } from 'react';
import { getSupabase } from '../../shared/api/supabase/client';
import { subscribeSharedChannel } from '../../shared/api/supabase/sharedChannel';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { toCentavos } from '../../shared/schemas/financialSchemas';
import type { Account } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import type { AccountBalanceSnapshot, AddAccountInput, UpdateAccountInput, UseAccountsReturn } from '../useAccounts';
import { investmentValuesToday, onInformedValuesChange, type TodayValue } from './investmentValues';
import { reloadWhenVisible } from './useSupabaseTable';

const ACCOUNT_TYPES: ReadonlySet<Account['type']> = new Set([
  'corrente', 'poupanca', 'investimento', 'cartao', 'divida',
]);


const ACCOUNT_COLUMNS = 'id, name, type, balance_cents, opening_date, created_at, updated_at';

export interface AccountRow {
  id: string;
  name: string | null;
  type: string | null;
  balance_cents: number | string | null;
  opening_date?: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** bigint do Postgres chega como number ou string de dígitos — nunca float. */
function validCents(value: unknown): Centavos | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value as Centavos;
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    const n = Number.parseInt(value, 10);
    if (Number.isSafeInteger(n)) return n as Centavos;
  }
  return undefined;
}

export function centsFromBigint(value: unknown): Centavos {
  return validCents(value) ?? (0 as Centavos);
}

function millisOrNull(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

export function mapAccountRow(row: AccountRow): Account {
  const type = ACCOUNT_TYPES.has(row.type as Account['type']) ? (row.type as Account['type']) : 'corrente';
  const opening = centsFromBigint(row.balance_cents);
  const account: Account = {
    id: row.id,
    name: row.name ?? '',
    type,
    balance: opening,
    openingBalance: opening,
    schemaVersion: 2,
    createdAt: millisOrNull(row.created_at),
    updatedAt: millisOrNull(row.updated_at),
  };
  if (typeof row.opening_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.opening_date)) {
    account.openingDate = row.opening_date;
  }
  return account;
}

export interface CashPosition {
  /** Saldo de hoje por conta, em centavos. */
  byAccount: Map<string, Centavos>;
  /** Líquido de hoje dos lançamentos sem conta, em centavos. */
  unassignedCents: Centavos;
}

/** Converte as linhas de cash_position (uma por conta + uma sem conta). */
export function parseCashPosition(data: unknown): CashPosition {
  const byAccount = new Map<string, Centavos>();
  let unassignedCents = 0 as Centavos;
  for (const raw of Array.isArray(data) ? data : []) {
    const row = raw as { account_id?: unknown; balance_cents?: unknown } | null;
    if (!row) continue;
    const cents = centsFromBigint(row.balance_cents);
    if (typeof row.account_id === 'string') byAccount.set(row.account_id, cents);
    else unassignedCents = cents;
  }
  return { byAccount, unassignedCents };
}

/** Não use fallback, zero inferido ou uma linha ambígua na comparação com extrato. */
function safeBalancesForComparison(data: unknown): Map<string, Centavos> {
  const balances = new Map<string, Centavos>();
  const seen = new Set<string>();
  for (const raw of Array.isArray(data) ? data : []) {
    const row = raw as { account_id?: unknown; balance_cents?: unknown } | null;
    if (typeof row?.account_id !== 'string' || !row.account_id) continue;
    const id = row.account_id;
    if (seen.has(id)) {
      balances.delete(id);
      continue;
    }
    seen.add(id);
    const cents = validCents(row.balance_cents);
    if (cents !== undefined) balances.set(id, cents);
  }
  return balances;
}

/** Data de hoje (YYYY-MM-DD) no fuso do aparelho. */
function todayISO(): string {
  return new Date().toLocaleDateString('sv-SE');
}

export function useAccountsSupabase(uid: string, verifyBalanceCoverage = false): UseAccountsReturn {
  const [accounts, setAccounts]               = useState<Account[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [accountsLoadFailed, setAccountsLoadFailed] = useState(false);
  const [unassignedCashCents, setUnassignedCashCents] = useState<Centavos>(0 as Centavos);

  // Só a resposta da consulta mais recente vale: evita que uma resposta atrasada
  // (ex.: de outro usuário, após troca de sessão) sobrescreva a lista atual.
  const latestRequest = useRef(0);
  const [balanceSnapshot, setBalanceSnapshot] = useState<(AccountBalanceSnapshot & { uid: string; completeCashPosition: boolean }) | null>(null);
  const [review, setReview] = useState<{ uid: string; revision: string } | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    if (TEST_MANUAL_CASH) setReview(null);
    setBalanceSnapshot(null);
    const request = ++latestRequest.current;
    const date = todayISO();
    const supabase = getSupabase();
    const [{ data, error, count }, position] = await Promise.all([
      supabase.from('accounts').select(ACCOUNT_COLUMNS, TEST_MANUAL_CASH || verifyBalanceCoverage ? { count: 'exact' } : undefined).order('name', { ascending: true }),
      supabase.rpc('cash_position', { p_today: date }),
    ]);
    if (request !== latestRequest.current) return;
    setAccountsLoadFailed(Boolean(error));
    if (error) {
      logSanitizedFirebaseError('accounts_load', error);
      return;
    }
    // Sem o saldo do servidor, mostra a abertura (melhor que zero).
    const cash = position.error ? null : parseCashPosition(position.data);
    if (position.error) logSanitizedFirebaseError('accounts_load', position.error);
    const mapped = (data ?? []).map(r => mapAccountRow(r as AccountRow));
    // Investimento: vale o saldo informado, não só a soma dos lançamentos.
    const investments = mapped.filter(a => a.type === 'investimento');
    let values: Map<string, TodayValue> | null = new Map();
    if (cash && investments.length > 0) {
      try {
        values = await investmentValuesToday(investments, cash.byAccount, date);
      } catch (err) {
        logSanitizedFirebaseError('accounts_load', err);
        values = null;
      }
      if (request !== latestRequest.current) return;
    }
    setAccounts(mapped.map(acc => {
      const value = values?.get(acc.id);
      if (value) return { ...acc, balance: value.cents, informedOn: value.informedOn };
      const today = cash?.byAccount.get(acc.id);
      return today === undefined ? acc : { ...acc, balance: today };
    }));
    const completeAccountList = Array.isArray(data) && data.length === count
      && data.every((r: AccountRow) => r && typeof r.id === 'string' && r.id.trim()
        && ACCOUNT_TYPES.has(r.type as Account['type']))
      && new Set(data.map((r: AccountRow) => r.id)).size === count;
    if (!position.error && Array.isArray(position.data) && date === todayISO()) {
      const byAccount = safeBalancesForComparison(position.data);
      values?.forEach((value, id) => byAccount.set(id, value.cents));
      // Sem saber o que foi informado, o saldo do investimento não está confirmado.
      if (values === null) investments.forEach(a => byAccount.delete(a.id));
      // A RPC deve devolver exatamente um saldo válido por conta e uma linha
      // explícita (inclusive zero) para lançamentos sem conta.
      const unassigned = position.data.filter(row => row?.account_id === null);
      const completeCashPosition = completeAccountList
        && byAccount.size === count
        && data.every((row: AccountRow) => byAccount.has(row.id))
        && position.data.length === byAccount.size + 1
        && unassigned.length === 1
        && validCents(unassigned[0]?.balance_cents) !== undefined;
      setBalanceSnapshot({
        uid, date, revision: request, completeAccountList, byAccount, completeCashPosition,
      });
    }
    setUnassignedCashCents(cash ? cash.unassignedCents : (0 as Centavos));
    if (TEST_MANUAL_CASH && completeAccountList) {
      setReview({ uid, revision: String(request) });
    }
  }, [uid, verifyBalanceCoverage]);

  useEffect(() => {
    if (!uid) {
      setBalanceSnapshot(null);
      latestRequest.current += 1;
      if (TEST_MANUAL_CASH) setReview(null);
      setAccounts([]);
      setUnassignedCashCents(0 as Centavos);
      setLoadingAccounts(false);
      return;
    }
    let active = true;
    setAccounts([]);
    setAccountsLoadFailed(false);
    setLoadingAccounts(true);
    void refresh().finally(() => { if (active) setLoadingAccounts(false); });

    // Tempo real: mudança nas contas ou nos lançamentos recarrega os saldos.
    // Canal compartilhado: várias telas com este hook ao mesmo tempo não quebram o app.
    // Recarrega quando o canal entra: cobre mudanças entre a consulta inicial e a assinatura.
    const leaveChannel = subscribeSharedChannel(
      `accounts:${uid}`,
      [
        { table: 'accounts', filter: `user_id=eq.${uid}` },
        { table: 'transactions', filter: `user_id=eq.${uid}` },
      ],
      () => { void refresh(); },
      () => { void refresh(); },
    );

    // Exclusões em outra aba/aparelho: o Realtime não filtra DELETE (ver reloadWhenVisible).
    const stopVisible = reloadWhenVisible(() => { void refresh(); });
    const stopInformed = onInformedValuesChange(uid, () => { void refresh(); });

    return () => {
      active = false;
      latestRequest.current += 1;
      stopVisible();
      stopInformed();
      leaveChannel();
    };
  }, [uid, refresh]);

  const addAccount = useCallback(async (data: AddAccountInput): Promise<string> => {
    if (TEST_MANUAL_CASH) setReview(null);
    if (!uid) throw new Error('Usuário não autenticado.');
    const { data: row, error } = await getSupabase()
      .from('accounts')
      .insert({
        name: data.name,
        type: data.type,
        balance_cents: toCentavos(data.balance),
        ...(data.openingDate ? { opening_date: data.openingDate } : {}),
      })
      .select('id')
      .single();
    if (error || !row) {
      logSanitizedFirebaseError('account_create', error);
      throw new Error('Não foi possível criar a conta.');
    }
    await refresh();
    return (row as { id: string }).id;
  }, [uid, refresh]);

  const updateAccount = useCallback(async (id: string, data: UpdateAccountInput): Promise<void> => {
    if (!uid || !id) return;
    if (TEST_MANUAL_CASH) setReview(null);
    const patch: Record<string, unknown> = {};
    if (typeof data.name === 'string')    patch['name'] = data.name;
    if (typeof data.type === 'string')    patch['type'] = data.type;
    if (typeof data.balance === 'number') patch['balance_cents'] = toCentavos(data.balance);
    if (typeof data.openingDate === 'string') patch['opening_date'] = data.openingDate;
    if (Object.keys(patch).length === 0) return;
    const { error } = await getSupabase().from('accounts').update(patch).eq('id', id);
    if (error) {
      logSanitizedFirebaseError('account_update', error);
      throw new Error('Não foi possível atualizar a conta.');
    }
    await refresh();
  }, [uid, refresh]);

  const removeAccount = useCallback(async (id: string): Promise<void> => {
    if (!uid || !id) return;
    if (TEST_MANUAL_CASH) setReview(null);
    const { error } = await getSupabase().from('accounts').delete().eq('id', id);
    if (error) {
      logSanitizedFirebaseError('account_delete', error);
      throw new Error('Não foi possível excluir a conta.');
    }
    await refresh();
  }, [uid, refresh]);

  return {
    accounts, loadingAccounts, accountsLoadFailed, addAccount, updateAccount, removeAccount, unassignedCashCents,
    accountBalanceSnapshot: balanceSnapshot?.uid === uid ? balanceSnapshot : null,
    cashPositionReady: balanceSnapshot?.uid === uid && balanceSnapshot.date === todayISO()
      && balanceSnapshot.completeCashPosition,
    manualCashReviewRevision: review?.uid === uid ? review.revision : undefined,
  };
}
