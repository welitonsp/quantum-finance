import { occurrenceRegistered, scheduledDueDate } from '../features/simulation/recurringDueDate';
import { parseTxDate } from '../shared/lib/txDate';
import { useMemo } from 'react';
import { toCentavos } from '../shared/types/money';
import type { Centavos } from '../shared/types/money';
import type { Account, RecurringTask } from '../shared/types/transaction';
import { isIncome } from '../utils/transactionUtils';

/** Reserva: guardada para outro fim, não entra no dinheiro do dia a dia. */
const RESERVE_TYPES = new Set<Account['type']>(['poupanca', 'investimento']);

/** Soma, em centavos, do saldo de hoje das contas de poupança e investimento. */
export function reserveCents(accounts: readonly Account[]): Centavos {
  return accounts.reduce((sum, a) => (RESERVE_TYPES.has(a.type) ? sum + a.balance : sum), 0) as Centavos;
}

/** Há reserva cadastrada, mas nenhuma conta corrente de onde gastar. */
export function onlyReserveAccounts(accounts: readonly Account[]): boolean {
  return accounts.some(a => RESERVE_TYPES.has(a.type)) && !accounts.some(a => a.type === 'corrente');
}

export type SpendingZone = 'safe' | 'caution' | 'danger';

export interface SpendingPower {
  availableCents: Centavos;
  /** Saldo usado na conta, já sem a reserva. */
  saldoCents: Centavos;
  /** Poupança e investimentos que ficaram de fora (0 quando nada foi separado). */
  reservedCents?: Centavos;
  pendingCommitmentsCents: Centavos;
  pendingCommitments: ReadonlyArray<{ id: string; label: string; amountCents: Centavos }>;
  cardInvoiceCents: Centavos;
  zone: SpendingZone;
}

interface Props {
  /** Saldo em float BRL (de moduleBalances). */
  saldo: number;
  recurringTasks: RecurringTask[];
  /** Fatura corrente do cartão — já em Centavos (totalFaturaCents de DashboardContent). */
  cardInvoiceCents: Centavos;
  /** Competência corrente no formato YYYY-MM (ex.: '2026-07'). */
  currentYYYYMM: string;
  /**
   * true quando `saldo` é o saldo de CAIXA (Supabase, cash_position): compra no
   * cartão só sai da conta quando a fatura é paga, então a fatura aberta ainda
   * vai sair e precisa ser descontada para chegar ao saldo livre. false no modo
   * legado, em que as compras no cartão já foram subtraídas do saldo.
   */
  subtractCardInvoice?: boolean;
  /**
   * Poupança e investimentos incluídos em `saldo`, a deixar de fora (decisão do
   * dono, 22/12/2026: só a conta corrente conta para gastar hoje). Só no saldo
   * de caixa, em que `saldo` é a soma dos saldos de hoje das contas.
   */
  reservedCents?: Centavos;
}

/**
 * Motor puro (só useMemo) do "Posso gastar hoje?" — o saldo livre:
 * saldo sem a reserva (poupança e investimentos) − compromissos fixos mensais ainda não registrados neste mês
 * − fatura aberta dos cartões (só quando o saldo é de caixa; ver subtractCardInvoice).
 *
 * `cardInvoiceCents` devolvido é o valor efetivamente descontado (0 quando não é).
 */
export function useSpendingPower({
  saldo,
  recurringTasks,
  cardInvoiceCents,
  currentYYYYMM,
  subtractCardInvoice = false,
  reservedCents = 0 as Centavos,
}: Props): SpendingPower {
  return useMemo(() => {
    const saldoCents = (toCentavos(saldo) - reservedCents) as Centavos;

    // Soma apenas saídas fixas mensais que ainda não foram registradas este mês.
    const pendingCommitments = recurringTasks
      .filter(t =>
        t.active && scheduledDueDate(parseTxDate(currentYYYYMM + '-01'), t) &&
        !isIncome(t.type ?? '') &&
        // anual só pesa no mês do vencimento (IPVA, IPTU, seguro do carro)
        (t.frequency !== 'anual' || t.dueMonth === Number(currentYYYYMM.slice(5, 7))) &&
        !occurrenceRegistered(t, currentYYYYMM),
      )
      .map(t => ({ id: t.id, label: t.description, amountCents: t.value_cents ?? toCentavos(t.value) }));
    const pendingCommitmentsCents = pendingCommitments.reduce((sum, t) => sum + t.amountCents, 0) as Centavos;

    const invoiceCents = (
      subtractCardInvoice && Number.isSafeInteger(cardInvoiceCents) && cardInvoiceCents > 0
        ? cardInvoiceCents
        : 0
    ) as Centavos;

    // Disponível pode ser positivo ou negativo (sem clamp).
    const available = (saldoCents - pendingCommitmentsCents - invoiceCents) as Centavos;

    // Zona: safe = disponível ≥ 20% do saldo; caution = 0–20%; danger = ≤ 0.
    let zone: SpendingZone = 'safe';
    if (available <= 0) {
      zone = 'danger';
    } else if (saldoCents > 0 && available < saldoCents * 0.2) {
      zone = 'caution';
    }

    return {
      availableCents: available,
      saldoCents,
      reservedCents,
      pendingCommitmentsCents,
      pendingCommitments,
      cardInvoiceCents: invoiceCents,
      zone,
    };
  }, [saldo, recurringTasks, cardInvoiceCents, currentYYYYMM, subtractCardInvoice, reservedCents]);
}
