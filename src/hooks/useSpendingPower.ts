import { occurrenceRegistered, scheduledDueDate } from '../features/simulation/recurringDueDate';
import { parseTxDate } from '../shared/lib/txDate';
import { useMemo } from 'react';
import { toCentavos } from '../shared/types/money';
import type { Centavos } from '../shared/types/money';
import type { Account, RecurringTask, Transaction } from '../shared/types/transaction';
import type { Bill } from '../features/bills/bills';
import { isIncome, isExpense, isCardPixBridge, isInvestmentMovement } from '../utils/transactionUtils';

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

export type CommitmentsIssue = 'loading' | 'unavailable' | 'review';

export interface BillsRead {
  status: 'ready' | 'loading' | 'unavailable';
  bills: readonly Bill[];
  today: string;
  transactions?: readonly Transaction[];
}

type Commitment = { id: string; label: string; amountCents: Centavos };

export interface SpendingPower {
  availableCents: Centavos;
  /** Saldo usado na conta, já sem a reserva. */
  saldoCents: Centavos;
  /** Poupança e investimentos que ficaram de fora (0 quando nada foi separado). */
  reservedCents?: Centavos;
  pendingCommitmentsCents: Centavos;
  pendingCommitments: ReadonlyArray<Commitment>;
  /** Parte dos compromissos já incluída em pendingCommitmentsCents, não um desconto extra. */
  debtCommitmentsCents?: Centavos;
  /** Se presente, nenhum consumidor pode divulgar a margem como confirmada. */
  commitmentsIssue?: CommitmentsIssue;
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
  /** Leitura canônica de Contas a pagar, com competência civil. */
  billsRead?: BillsRead;
}

/**
 * A ocorrência confirmada pelo banco prevalece sobre o cadastro. Faturas não
 * entram aqui (são descontadas uma vez pelo motor de cartões). Nenhuma previsão
 * do extrato é uma obrigação confirmada. Em dúvida, a margem fica indisponível.
 */
function confirmedCommitments(
  read: BillsRead, month: string, tasks: RecurringTask[], recurring: Commitment[],
): { items: Commitment[]; debtCents: Centavos; issue?: CommitmentsIssue } {
  const fail = (issue: CommitmentsIssue) => ({ items: [], debtCents: 0 as Centavos, issue });
  if (read.status !== 'ready') return fail(read.status);
  if (read.today.slice(0, 7) !== month) return fail('review');
  const ids = new Set<string>();
  const fixedIds = new Set<string>();
  const open: Bill[] = [];
  let debtCents = 0;
  for (const bill of read.bills) {
    if (bill.dueDate.slice(0, 7) > month) continue;
    const key = `${bill.kind}:${bill.key}`;
    if (ids.has(key)) return fail('review');
    ids.add(key);
    if (bill.kind === 'conta' && bill.month === month) fixedIds.add(bill.refId);
    if (bill.status === 'a_conferir') return fail('review');
    if (bill.status === 'paga') {
      if (!bill.paidOn || bill.paidOn > read.today) return fail('review');
      continue;
    }
    if (bill.kind === 'cartao') continue;
    if (!Number.isSafeInteger(bill.amountCents) || bill.amountCents <= 0) return fail('review');
    if (bill.kind === 'divida') {
      if (bill.status === 'a_vencer' && bill.dueDate < read.today) return fail('review');
      debtCents += bill.amountCents;
      if (!Number.isSafeInteger(debtCents)) return fail('review');
    }
    open.push(bill);
  }

  // Um cadastro de conta não pode ser abatido outra vez como dívida se sua
  // identidade for duvidosa. Igualdade só sinaliza conferência, nunca concilia.
  const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const fixed = open.filter(b => b.kind === 'conta');
  if (open.some(b => b.kind === 'divida' && fixed.some(f =>
    f.amountCents === b.amountCents && (f.dueDate === b.dueDate || normalize(f.description) === normalize(b.description)),
  ))) return fail('review');

  // Um pagamento anterior ao vencimento pode já estar no extrato sem baixa
  // da ocorrência. Uma referência explícita em outra conta elimina o candidato;
  // coincidência de valor/data/nome nunca autoriza conciliar ou descontar duas vezes.
  if (read.transactions && open.length > 0) {
    const linked = new Set(read.bills
      .filter(b => b.status === 'paga' && b.paidOn && b.paidOn <= read.today && b.transactionId)
      .map(b => b.transactionId!));
    const openAmounts = new Set(open.map(b => b.amountCents as number));
    const byAmount = new Map<number, Transaction[]>();
    for (const tx of read.transactions) {
      if (linked.has(tx.id) || tx.isDeleted || tx.deletedAt || tx.cardId || tx.paidInvoiceMonth !== undefined
        || !isExpense(tx.type) || isCardPixBridge(tx) || isInvestmentMovement(tx)
        || !tx.date || tx.date.slice(0, 10) > read.today || !Number.isSafeInteger(tx.value_cents)) continue;
      const amount = Math.abs(tx.value_cents!);
      if (!openAmounts.has(amount)) continue;
      const matches = byAmount.get(amount) ?? [];
      matches.push(tx); byAmount.set(amount, matches);
    }
    const day = (iso: string) => Date.parse(iso.slice(0, 10) + 'T00:00:00Z') / 86_400_000;
    if (open.some(b => (byAmount.get(b.amountCents) ?? []).some(tx => {
      if (b.accountId && tx.accountId && b.accountId !== tx.accountId) return false;
      const distance = day(tx.date) - day(b.dueDate);
      if (distance < -20 || distance > 10 || !Number.isFinite(distance)) return false;
      const name = normalize(b.description);
      const description = normalize(tx.description);
      return Math.abs(distance) <= 3 || (name.length >= 5 && description.includes(name));
    }))) return fail('review');
  }

  // my_bills não inclui fixos que ainda serão lançados no cartão.
  const onCard = new Set(tasks.filter(t => t.cardId).map(t => t.id));
  if (recurring.some(item => !onCard.has(item.id) && !fixedIds.has(item.id))) return fail('review');
  const items = [
    ...open.map(b => ({
      id: `${b.kind}:${b.key}`, label: b.kind === 'divida' ? `Parcela: ${b.description}` : b.description,
      amountCents: b.amountCents,
    })),
    ...recurring.filter(item => onCard.has(item.id)),
  ];
  if (items.some(i => !Number.isSafeInteger(i.amountCents) || i.amountCents <= 0)
    || !Number.isSafeInteger(items.reduce((sum, i) => sum + i.amountCents, 0))) return fail('review');
  return { items, debtCents: debtCents as Centavos };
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
  billsRead,
}: Props, shared?: SpendingPower): SpendingPower {
  return useMemo(() => {
    // O App é a fonte de verdade quando já calculou a margem.
    if (shared) return shared;
    const saldoCents = (toCentavos(saldo) - reservedCents) as Centavos;

    // Soma apenas saídas fixas mensais que ainda não foram registradas este mês.
    const recurring = recurringTasks
      .filter(t =>
        t.active && scheduledDueDate(parseTxDate(currentYYYYMM + '-01'), t) &&
        !isIncome(t.type ?? '') &&
        // anual só pesa no mês do vencimento (IPVA, IPTU, seguro do carro)
        (t.frequency !== 'anual' || t.dueMonth === Number(currentYYYYMM.slice(5, 7))) &&
        !occurrenceRegistered(t, currentYYYYMM),
      )
      .map(t => ({ id: t.id, label: t.description, amountCents: t.value_cents ?? toCentavos(t.value) }));
    const confirmed = billsRead ? confirmedCommitments(billsRead, currentYYYYMM, recurringTasks, recurring) : undefined;
    const pendingCommitments = confirmed?.items ?? recurring;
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
      ...(confirmed ? { debtCommitmentsCents: confirmed.debtCents } : {}),
      ...(confirmed?.issue ? { commitmentsIssue: confirmed.issue } : {}),
      cardInvoiceCents: invoiceCents,
      zone,
    };
  }, [saldo, recurringTasks, cardInvoiceCents, currentYYYYMM, subtractCardInvoice, reservedCents, billsRead, shared]);
}
