/**
 * cardProjection.ts — Motor puro de projeção de faturas de cartão de crédito.
 * Zero React, zero Firebase, zero I/O. 100% testável.
 *
 * Responde, para um cartão e um conjunto de transações, a três perguntas que a
 * FASE C exige e que `calcCardMetrics` (fatura atual apenas) não respondia:
 *   1. Quais são as faturas FUTURAS já comprometidas, por competência/mês?
 *   2. Quanto do limite está comprometido além da fatura atual (parcelas futuras)?
 *   3. Qual o limite EFETIVO disponível = limite − (fatura atual + parcelas futuras)?
 *
 * ── Convenção de competência (importante) ─────────────────────────────────────
 * Aqui a competência rotula a fatura pelo MÊS DE INÍCIO da janela de faturamento
 * (mesma convenção usada por `payInvoice`/`calcCardMetrics` ao gravar e casar
 * `paidInvoiceMonth`). Isto é DIFERENTE de `computeCompetencia` em
 * `shared/lib/competencia`, que rotula uma parcela pelo mês de FECHAMENTO/cobrança.
 * As duas convenções descrevem a mesma fatura física, deslocadas em um mês; usar
 * a convenção de início é o que permite o abatimento correto de pagamentos.
 */
import type { Centavos } from '../shared/types/money';
import type { CardInvoicePaymentOption, CreditCardWithMetrics, Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, isExpense, isExplicitCardCreditLine, isIncome } from '../utils/transactionUtils';

export { isExplicitCardCreditLine };

// ─── Tipos públicos ───────────────────────────────────────────────────────────

export interface CardInvoicePeriod {
  /** Competência da fatura no formato YYYY-MM (mês de início da janela). */
  competencia: string;
  /** Soma das cobranças do período em centavos inteiros. */
  chargesCents: Centavos;
  /** Soma dos pagamentos atribuídos ao período (paidInvoiceMonth) em centavos. */
  paymentsCents: Centavos;
  /** Créditos/estornos lançados no cartão no período (entrada com cardId), em centavos. */
  creditsCents?: Centavos;
  /** Fatura líquida do período = max(0, cobranças − créditos − pagamentos). */
  netCents: Centavos;
}

export interface CardProjectionInput {
  cardId: string;
  /** Dia de fechamento do cartão (1–31). */
  closingDay: number;
  /** Limite total do cartão em centavos inteiros. */
  limitCents: Centavos;
  /** Todas as transações do usuário (filtradas internamente por cardId). */
  transactions: Transaction[];
  /** Data de referência (hoje) no formato YYYY-MM-DD. */
  referenceDateISO: string;
  /**
   * Opt-in: abate apenas pagamentos com data civil de lançamento até a referência.
   * Sem opção, preserva o cálculo por competência. Não confirma quitação no emissor.
   */
  paymentCutoff?: 'reference-date';
  /** Dia de vencimento (1–31). Sem ele, a fatura fechada a pagar não é calculada. */
  dueDay?: number;
}

export interface CardProjectionResult {
  /** Com corte por data, há pagamento não nulo cuja data não permite abatimento. */
  hasUnverifiedPaymentDates?: boolean;
  /** Competência da fatura atual (YYYY-MM). */
  currentCompetencia: string;
  /** Fatura atual (aberta) líquida em centavos. */
  currentInvoiceCents: Centavos;
  /** Competência da fatura fechada mais recente (YYYY-MM): a anterior à aberta. */
  closedCompetencia: string;
  /**
   * Fatura fechada que ainda vai vencer (entre o fechamento e o vencimento),
   * líquida dos pagamentos, em centavos. 0 depois do vencimento ou sem dueDay.
   */
  closedInvoiceCents: Centavos;
  /** Vencimento da fatura fechada (YYYY-MM-DD), ou null sem dueDay. */
  closedDueDateISO: string | null;
  /** Faturas futuras com saldo líquido > 0, ordenadas por competência crescente. */
  futureInvoices: CardInvoicePeriod[];
  /** Escolhas para registrar saldo local; não integram o limite nem a previsão da Home. */
  invoicePaymentOptions: CardInvoicePaymentOption[];
  /** Total comprometido em faturas futuras (soma dos líquidos) em centavos. */
  committedFutureCents: Centavos;
  /** Total em aberto = fatura fechada a pagar + fatura atual + comprometido futuro, em centavos. */
  openTotalCents: Centavos;
  /** Limite efetivo disponível = max(0, limite − total em aberto), em centavos. */
  effectiveAvailableCents: Centavos;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Competência (YYYY-MM) da fatura que contém `dateISO`, rotulada pelo mês de
 * início da janela de faturamento. Uma data com `dia < closingDay` pertence à
 * janela aberta no fechamento do mês anterior; caso contrário, ao mês corrente.
 *
 * Comparação feita sobre componentes inteiros (sem `Date`), evitando o
 * desencontro UTC/local que já causou regressão no cálculo de fatura.
 */
export function invoiceCompetenciaForDate(dateISO: string, closingDay: number): string {
  const parts = dateISO.slice(0, 10).split('-').map(Number);
  const y = parts[0] ?? 2000;
  const m = parts[1] ?? 1; // 1-based
  const d = parts[2] ?? 1;

  let labelYear = y;
  let labelMonth = m;
  // Fechamento em 29–31 num mês mais curto acontece no último dia do mês
  // (ex.: fechamento 31 em fevereiro fecha no dia 28/29).
  const diasNoMes = new Date(y, m, 0).getDate();
  const fechamentoEfetivo = Math.min(closingDay, diasNoMes);
  if (closingDay >= 1 && closingDay <= 31 && d < fechamentoEfetivo) {
    labelMonth -= 1;
    if (labelMonth < 1) { labelMonth = 12; labelYear -= 1; }
  }
  return `${labelYear}-${String(labelMonth).padStart(2, '0')}`;
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

function clampedDate(ym: string, day: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = Math.min(day, new Date(y, m, 0).getDate());
  return `${ym}-${String(d).padStart(2, '0')}`;
}

/**
 * Vencimento da fatura que FECHOU no início da janela `currentCompetencia`.
 * O fechamento cai no dia `closingDay` do mês `currentCompetencia`; o
 * vencimento é no mesmo mês quando `dueDay > closingDay` (fecha 5, vence 15) e
 * no mês seguinte quando não (fecha 25, vence 5). Dias 29–31 são limitados ao
 * fim do mês.
 */
export function closedInvoiceDueDate(currentCompetencia: string, closingDay: number, dueDay: number): string {
  const dueMonth = dueDay > closingDay ? currentCompetencia : shiftMonth(currentCompetencia, 1);
  return clampedDate(dueMonth, dueDay);
}

/**
 * Mês de vencimento de uma fatura FUTURA, cuja competência é o início da janela.
 * Sem dia de vencimento válido, usa o mês de fechamento como estimativa explícita.
 */
export function futureInvoiceDueMonth(competencia: string, closingDay: number, dueDay: number): string {
  const closingMonth = shiftMonth(competencia, 1);
  return Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31
    ? closedInvoiceDueDate(closingMonth, closingDay, dueDay).slice(0, 7)
    : closingMonth;
}

/**
 * Data de vencimento (YYYY-MM-DD) da fatura de competência `competencia`
 * (início da janela). É o dia em que o pagamento sai da conta.
 */
export function invoiceDueDateISO(competencia: string, closingDay: number, dueDay: number): string {
  return closedInvoiceDueDate(shiftMonth(competencia, 1), closingDay, dueDay);
}

/**
 * A fatura que vence no mês `dueMonth` (YYYY-MM) e se ela já está paga. Só conta como
 * paga com pagamento ligado a ela e sem nada a pagar; sem ligação, continua a vencer.
 */
export function invoiceDueInMonth(
  card: { id: string; closingDay: number; dueDay: number },
  dueMonth: string,
  transactions: Transaction[],
  todayISO: string,
): { competencia: string; dueDateISO: string; paid: boolean } {
  const closingMonth = card.dueDay > card.closingDay ? dueMonth : shiftMonth(dueMonth, -1);
  const competencia = shiftMonth(closingMonth, -1);
  const hasPayment = transactions.some(tx => tx.cardId === card.id && tx.paidInvoiceMonth === competencia
    && isActive(tx) && hasPaymentDateThrough(tx.date, todayISO));
  const paid = hasPayment && !projectCardInvoices({
    cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay, limitCents: 0 as Centavos,
    transactions, referenceDateISO: todayISO, paymentCutoff: 'reference-date',
  }).invoicePaymentOptions.some(option => option.competencia === competencia);
  return { competencia, dueDateISO: clampedDate(dueMonth, card.dueDay), paid };
}

function txDateYMD(tx: Transaction): string {
  return String(tx.date || tx.createdAt || '').slice(0, 10);
}

export function hasPaymentDateThrough(date: string | undefined, cutoff: string): boolean {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > cutoff) return false;
  const utc = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === date;
}

function isActive(tx: Transaction): boolean {
  return tx.isDeleted !== true && !tx.deletedAt;
}

/** Cartões cuja estimativa inclui um pagamento não confirmado até a data civil. */
export function cardsWithUnconfirmedInvoicePayments(transactions: readonly Transaction[], todayISO: string): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const tx of transactions) {
    if (tx.cardId && tx.paidInvoiceMonth !== undefined && isActive(tx) &&
        !hasPaymentDateThrough(tx.date, todayISO) && getTransactionAbsCentavos(tx) > 0) {
      ids.add(tx.cardId);
    }
  }
  return ids;
}

/** Pressupõe histórico completo. Parcela futura e fatura antiga vencida não entram no total atual. */
export function hasUnconfirmedCurrentInvoiceTotal(
  cards: readonly CreditCardWithMetrics[],
  transactions: Transaction[],
  todayISO: string,
  affectedCardIds = cardsWithUnconfirmedInvoicePayments(transactions, todayISO),
): boolean {
  return cards.some(card => {
    if (!affectedCardIds.has(card.id)) return false;
    const withoutUnconfirmed = projectCardInvoices({
      cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay,
      limitCents: card.metrics.limitCents, transactions,
      referenceDateISO: todayISO, paymentCutoff: 'reference-date',
    });
    const reported = card.metrics.faturaCents + (card.metrics.closedInvoiceCents ?? 0);
    return withoutUnconfirmed.currentInvoiceCents + withoutUnconfirmed.closedInvoiceCents > reported;
  });
}

// ─── Função principal ─────────────────────────────────────────────────────────

export function projectCardInvoices(input: CardProjectionInput): CardProjectionResult {
  const { cardId, closingDay, limitCents, transactions, referenceDateISO } = input;

  const currentCompetencia = invoiceCompetenciaForDate(referenceDateISO, closingDay);

  const chargesByComp  = new Map<string, Centavos>();
  const creditsByComp  = new Map<string, Centavos>();
  const paymentsByComp = new Map<string, Centavos>();
  let hasUnverifiedPaymentDates = false;

  for (const tx of transactions) {
    if (tx.cardId !== cardId) continue;
    if (!isActive(tx)) continue;

    // Pagamentos de fatura são atribuídos à competência que quitam.
    if (tx.paidInvoiceMonth !== undefined) {
      const amount = getTransactionAbsCentavos(tx);
      if (input.paymentCutoff === 'reference-date'
        && !hasPaymentDateThrough(tx.date, referenceDateISO.slice(0, 10))) {
        hasUnverifiedPaymentDates ||= amount > 0;
        continue;
      }
      const comp = tx.paidInvoiceMonth;
      paymentsByComp.set(comp, ((paymentsByComp.get(comp) ?? 0) + amount) as Centavos);
      continue;
    }

    // Entrada ambígua não abate a fatura: um pagamento pode vir com descrição genérica.
    if (isIncome(tx.type)) {
      if (!isExplicitCardCreditLine(tx.description)) continue;
      const creditDate = txDateYMD(tx);
      if (!creditDate) continue;
      const creditComp = invoiceCompetenciaForDate(creditDate, closingDay);
      creditsByComp.set(creditComp, ((creditsByComp.get(creditComp) ?? 0) + getTransactionAbsCentavos(tx)) as Centavos);
      continue;
    }
    if (!isExpense(tx.type)) continue;
    const dateYMD = txDateYMD(tx);
    if (!dateYMD) continue;
    const comp = invoiceCompetenciaForDate(dateYMD, closingDay);
    chargesByComp.set(comp, ((chargesByComp.get(comp) ?? 0) + getTransactionAbsCentavos(tx)) as Centavos);
  }

  const buildPeriod = (competencia: string): CardInvoicePeriod => {
    const chargesCents  = (chargesByComp.get(competencia)  ?? 0) as Centavos;
    const paymentsCents = (paymentsByComp.get(competencia) ?? 0) as Centavos;
    const creditsCents  = (creditsByComp.get(competencia)  ?? 0) as Centavos;
    const netCents = Math.max(0, chargesCents - creditsCents - paymentsCents) as Centavos;
    return creditsCents > 0
      ? { competencia, chargesCents, creditsCents, paymentsCents, netCents }
      : { competencia, chargesCents, paymentsCents, netCents };
  };

  const currentInvoiceCents = buildPeriod(currentCompetencia).netCents;

  // Fatura fechada: entre o fechamento e o vencimento ela ainda vai sair da
  // conta e continua ocupando o limite. Depois do vencimento o app assume que
  // foi paga (muitos pagamentos são feitos fora do app e não ficam ligados ao
  // cartão), para não travar o limite com faturas antigas.
  const closedCompetencia = shiftMonth(currentCompetencia, -1);
  const validDue = input.dueDay !== undefined && input.dueDay >= 1 && input.dueDay <= 31;
  const closedDueDateISO = validDue
    ? closedInvoiceDueDate(currentCompetencia, closingDay, input.dueDay as number)
    : null;
  const closedInvoiceCents = (closedDueDateISO !== null && referenceDateISO.slice(0, 10) <= closedDueDateISO
    ? buildPeriod(closedCompetencia).netCents
    : 0) as Centavos;

  const futureInvoices = [...chargesByComp.keys()]
    .filter(comp => comp > currentCompetencia)
    .sort()
    .map(buildPeriod)
    .filter(period => period.netCents > 0);

  const committedFutureCents = futureInvoices.reduce(
    (sum, period) => (sum + period.netCents) as Centavos,
    0 as Centavos,
  );

  const invoicePaymentOptions = [...chargesByComp.keys()]
    .filter(comp => comp <= currentCompetencia && /^\d{4}-(0[1-9]|1[0-2])$/.test(comp))
    .sort((a, b) => b.localeCompare(a))
    .map(buildPeriod)
    .filter(period => period.netCents > 0)
    .map((period): CardInvoicePaymentOption => {
      const closingMonth = shiftMonth(period.competencia, 1);
      const dueDateISO = validDue
        ? closedInvoiceDueDate(closingMonth, closingDay, input.dueDay as number)
        : null;
      return {
        competencia: period.competencia,
        netCents: period.netCents,
        closingDateISO: clampedDate(closingMonth, closingDay),
        dueDateISO,
        status: period.competencia === currentCompetencia
          ? 'open'
          : dueDateISO !== null && referenceDateISO.slice(0, 10) > dueDateISO
            ? 'past-due-date'
            : 'closed',
      };
    });

  const openTotalCents = (closedInvoiceCents + currentInvoiceCents + committedFutureCents) as Centavos;
  const effectiveAvailableCents = Math.max(0, limitCents - openTotalCents) as Centavos;

  return {
    ...(input.paymentCutoff === 'reference-date' ? { hasUnverifiedPaymentDates } : {}),
    currentCompetencia,
    currentInvoiceCents,
    closedCompetencia,
    closedInvoiceCents,
    closedDueDateISO,
    futureInvoices,
    invoicePaymentOptions,
    committedFutureCents,
    openTotalCents,
    effectiveAvailableCents,
  };
}
