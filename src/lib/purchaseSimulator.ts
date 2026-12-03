/**
 * purchaseSimulator.ts — Motor puro de decisão de compra.
 * Zero React, zero Firebase, zero I/O. 100% testável.
 */
import Decimal from 'decimal.js';
import type { Centavos } from '../shared/types/money';
import { computeCompetencia } from '../shared/lib/competencia';

export { computeCompetencia };

/**
 * CDI mensal de referência: Selic de 13,75% a.a. (Copom de 04/11/2026), CDI
 * ≈ 13,65% a.a. → (1,1365)^(1/12) − 1 ≈ 1,07% a.m. Revisar a cada Copom.
 */
export const DEFAULT_CDI_MONTHLY = 0.0107;
export const DEFAULT_CDI_REFERENCIA = 'Selic 13,75% (Copom 04/11/2026)';

// ─── Tipos públicos ───────────────────────────────────────────────────────────

export interface PurchaseSimulatorInput {
  /** Valor da compra em centavos */
  priceCents: Centavos;
  /** Número de parcelas (1 = à vista) */
  installments: number;
  /** Dia de fechamento do cartão (1–31) */
  closingDay: number;
  /** Data da compra no formato YYYY-MM-DD */
  purchaseDateISO: string;

  /** Saldo disponível em centavos */
  currentBalanceCents: Centavos;
  /** Renda mensal em centavos (opcional) */
  monthlyIncomeCents?: Centavos;
  /** % máximo do limite que pode ser comprometido (default 0.30 = 30%) */
  commitmentLimitPct?: number;
  /** Parcela MENSAL já comprometida (maior fatura futura do cartão), em centavos */
  currentCommittedCents?: Centavos;
  /** Desconto para pagamento à vista, ex: 0.05 = 5% (default 0) */
  cashDiscountPct?: number;

  /** Taxa CDI mensal, ex: 0.0107 = 1,07% a.m. (default: DEFAULT_CDI_MONTHLY) */
  cdiMonthlyRate?: number;

  /** Limite efetivo real do cartão em centavos (FASE D-2).
   * Quando fornecido, substitui currentBalanceCents no critério do veredito. */
  cardEffectiveLimitCents?: Centavos;
}

export type VerdictColor = 'green' | 'yellow' | 'red';

export interface InvoiceImpact {
  /** Mês de competência no formato YYYY-MM */
  competencia: string;
  /** Impacto desta compra na fatura (centavos) */
  additionalCents: Centavos;
}

export interface PurchaseSimulatorResult {
  verdict: VerdictColor;
  /** Explicações em português, máx 3 itens */
  verdictReasons: string[];

  /** Valor de cada parcela (divisão inteira; última recebe o restante) */
  installmentAmountCents: Centavos;
  /** Custo total da compra em centavos */
  totalCostCents: Centavos;
  /** Impacto por competência de fatura */
  invoiceImpact: InvoiceImpact[];

  /** Preço à vista (= priceCents, sem juros) */
  cashPriceCents: Centavos;
  /** Diferença de custo entre parcelado e à vista (0 quando sem juros) */
  installmentExtraCents: Centavos;

  /** Rendimento líquido de IR ao deixar o dinheiro no CDI e pagar as parcelas mês a mês */
  investmentGainCents?: Centavos;
  /** Vantagem de parcelar sobre pagar à vista com desconto (> 0 = parcelar é melhor) */
  investmentNetAdvantage?: Centavos;
  /** Valor à vista com desconto, em centavos (= preço quando sem desconto) */
  cashPriceWithDiscountCents: Centavos;

  /** Limite de comprometimento disponível após esta compra (centavos) */
  effectiveLimitAfterCents: Centavos;
  /** Percentual do limite comprometido após a compra */
  limitUsagePct: number;
}

// ─── Função principal ─────────────────────────────────────────────────────────

export function simulatePurchase(input: PurchaseSimulatorInput): PurchaseSimulatorResult {
  const {
    priceCents,
    installments,
    closingDay,
    purchaseDateISO,
    currentBalanceCents,
    monthlyIncomeCents,
    commitmentLimitPct = 0.30,
    currentCommittedCents = 0 as Centavos,
    cdiMonthlyRate = DEFAULT_CDI_MONTHLY,
    cardEffectiveLimitCents,
    cashDiscountPct = 0,
  } = input;
  const discount = Number.isFinite(cashDiscountPct) ? Math.min(Math.max(cashDiscountPct, 0), 0.9) : 0;
  const cashPriceWithDiscountCents = new Decimal(priceCents).times(1 - discount)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() as Centavos;

  // ── 1. Parcelas (divisão inteira; restante na última) ──────────────────────
  const n = Math.max(1, Math.floor(installments));
  // Safe integer division: compute remainder first so (priceCents - rem) divides n exactly.
  const _rem = priceCents % n;
  const installmentCents = ((priceCents - _rem) / n) as Centavos;
  const lastInstallmentCents = (installmentCents + _rem) as Centavos;
  const totalCostCents = priceCents; // sem juros (cartão padrão)

  // ── 2. Impacto por competência ─────────────────────────────────────────────
  const invoiceImpact: InvoiceImpact[] = [];
  for (let i = 0; i < n; i++) {
    const competencia = computeCompetencia(purchaseDateISO, closingDay, i);
    const additionalCents = (i === n - 1 ? lastInstallmentCents : installmentCents) as Centavos;
    invoiceImpact.push({ competencia, additionalCents });
  }

  // ── 3. Comprometimento mensal ──────────────────────────────────────────────
  const newCommittedCents = (currentCommittedCents + installmentCents) as Centavos;

  const limitUsagePct =
    monthlyIncomeCents && monthlyIncomeCents > 0
      ? newCommittedCents / monthlyIncomeCents
      : 0;

  const effectiveLimitAfterCents = cardEffectiveLimitCents !== undefined
    ? (Math.max(0, cardEffectiveLimitCents - priceCents) as Centavos)
    : monthlyIncomeCents
      ? (Math.max(0, new Decimal(monthlyIncomeCents).times(commitmentLimitPct)
          .toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber() - newCommittedCents) as Centavos)
      : (Math.max(0, currentBalanceCents - priceCents) as Centavos);

  // ── 4. Comparação CDI (parcelar vs pagar à vista e investir) ───────────────
  let investmentGainCents: Centavos | undefined;
  let investmentNetAdvantage: Centavos | undefined;

  if (n > 1 && cdiMonthlyRate > 0) {
    investmentGainCents = netInvestmentGainCents(priceCents, n, cdiMonthlyRate, installmentCents, lastInstallmentCents);
    // Parcelado custa o preço menos o rendimento; à vista custa o preço com desconto.
    investmentNetAdvantage = (cashPriceWithDiscountCents - (priceCents - investmentGainCents)) as Centavos;
  } else if (n > 1) {
    investmentNetAdvantage = (cashPriceWithDiscountCents - priceCents) as Centavos;
  }

  // ── 5. Veredito ────────────────────────────────────────────────────────────
  const reasons: string[] = [];
  let verdict: VerdictColor = 'green';

  if (cardEffectiveLimitCents !== undefined) {
    if (priceCents > cardEffectiveLimitCents) {
      verdict = 'red';
      reasons.push('Compra excede o limite efetivo disponível do cartão');
    } else if (monthlyIncomeCents && limitUsagePct > commitmentLimitPct) {
      verdict = 'yellow';
      reasons.push(
        `Comprometimento chegaria a ${(limitUsagePct * 100).toFixed(0)}% da renda mensal`,
      );
    }
  } else {
    if (priceCents > currentBalanceCents) {
      verdict = 'red';
      reasons.push('Compra supera o saldo disponível');
    } else if (monthlyIncomeCents && limitUsagePct > commitmentLimitPct) {
      verdict = 'yellow';
      reasons.push(
        `Comprometimento chegaria a ${(limitUsagePct * 100).toFixed(0)}% da renda mensal`,
      );
    }
  }

  const brl = (c: number) => (c / 100).toLocaleString('pt-BR', {
    style: 'currency', currency: 'BRL', maximumFractionDigits: 0,
  });
  if (n > 1 && investmentNetAdvantage !== undefined) {
    if (investmentNetAdvantage > 0) {
      reasons.push(`Parcelar e deixar o dinheiro no CDI economiza cerca de ${brl(investmentNetAdvantage)}, já descontado o IR`);
    } else if (investmentNetAdvantage < 0) {
      reasons.push(`Pagar à vista sai cerca de ${brl(-investmentNetAdvantage)} mais barato`);
    }
  }

  if (reasons.length === 0 || (reasons.length === 1 && verdict === 'green')) {
    if (!reasons.some(r => r.includes('saldo') || r.includes('renda'))) {
      reasons.unshift('Compra dentro das margens financeiras saudáveis');
    }
  }

  return {
    verdict,
    verdictReasons: reasons.slice(0, 3),
    installmentAmountCents: installmentCents,
    totalCostCents,
    invoiceImpact,
    cashPriceCents: priceCents,
    cashPriceWithDiscountCents,
    installmentExtraCents: 0 as Centavos,
    ...(investmentGainCents !== undefined ? { investmentGainCents } : {}),
    ...(investmentNetAdvantage !== undefined ? { investmentNetAdvantage } : {}),
    effectiveLimitAfterCents,
    limitUsagePct,
  };
}

/** IR regressivo da renda fixa pelo prazo em meses (≈30 dias cada). */
export function irRegressivo(months: number): number {
  const days = months * 30;
  if (days <= 180) return 0.225;
  if (days <= 360) return 0.20;
  if (days <= 720) return 0.175;
  return 0.15;
}

/**
 * Rendimento líquido de deixar o valor da compra no CDI e pagar uma parcela no
 * fim de cada mês: o saldo aplicado CAI a cada parcela (não rende o preço cheio
 * pelo prazo todo). IR regressivo sobre o rendimento.
 */
export function netInvestmentGainCents(
  priceCents: number,
  n: number,
  monthlyRate: number,
  installmentCents: number,
  lastInstallmentCents: number,
): Centavos {
  let balance = new Decimal(priceCents);
  for (let i = 1; i <= n; i++) {
    balance = balance.times(new Decimal(1).plus(monthlyRate));
    balance = balance.minus(i === n ? lastInstallmentCents : installmentCents);
  }
  // O que sobra depois de pagar todas as parcelas é o rendimento bruto.
  const gross = Decimal.max(balance, 0);
  return gross.times(1 - irRegressivo(n)).toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber() as Centavos;
}
