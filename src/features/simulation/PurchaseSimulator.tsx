/**
 * PurchaseSimulator.tsx — Simulador de Decisão de Compra (FASE 3)
 * Responde "posso comprar isso agora?" com veredito verde/amarelo/vermelho.
 */
import { useState, useMemo, useCallback, useId } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  ShoppingCart, CheckCircle2, AlertTriangle, XCircle,
  TrendingUp, CalendarDays, CreditCard, Info, Sparkles,
} from 'lucide-react';
import { toCentavos, formatBRL } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import { formatPercent } from '../../utils/formatters';
import { todayLocalISO } from '../../shared/lib/txDate';
import { simulatePurchase, DEFAULT_CDI_MONTHLY, DEFAULT_CDI_REFERENCIA } from '../../lib/purchaseSimulator';

/** "1,07" — padrão do campo CDI mensal (%) no formato brasileiro. */
const DEFAULT_CDI_MONTHLY_STR = (DEFAULT_CDI_MONTHLY * 100).toFixed(2).replace('.', ',');
import type { PurchaseSimulatorResult, VerdictColor } from '../../lib/purchaseSimulator';
import { useBudgets } from '../../hooks/useBudgets';
import { MARKET_BUDGET_CATEGORY, marketCashImpact } from '../shopping/lib/marketBudget';
import { usePrivacy } from '../../contexts/PrivacyContext';
import type { Transaction, ModuleBalances, CreditCardWithMetrics } from '../../shared/types/transaction';
import { useAgentAction } from '../../hooks/useAgentAction';
import { ActionConfirmationSheet } from '../ai-agent/ActionConfirmationSheet';
import type { ActionProposal } from '../../shared/schemas/agentSchemas';
import { ModuleHeader, moduleCard } from '../../shared/components/ui/ModuleLayout';

// ─── Helper de formatação ──────────────────────────────────────────────────────
const MONTH_NAMES_PT = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
] as const;

function formatCompetencia(ym: string): string {
  const [y, m] = ym.split('-');
  const idx = parseInt(m ?? '1', 10) - 1;
  return `${MONTH_NAMES_PT[idx] ?? m}/${y}`;
}

/** "1.234,56", "1234,56" ou "1234.56" → texto com ponto decimal. */
function normalizeDecimal(raw: string): string {
  const s = raw.replace(/\s/g, '');
  return s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
}

/** Percentual digitado (vírgula ou ponto) → fração, ex.: "1,15" → 0.0115. Inválido → null. */
export function parsePercentInput(raw: string): number | null {
  const clean = normalizeDecimal(raw);
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  return Number(clean) / 100;
}

function parseBrlInput(raw: string): Centavos | null {
  const clean = normalizeDecimal(raw);
  if (!clean || isNaN(Number(clean))) return null;
  try {
    return toCentavos(clean);
  } catch {
    return null;
  }
}

/** Maior fatura futura do cartão: o quanto da renda mensal já está preso em parcelas. */
function largestFutureInvoiceCents(invoices: ReadonlyArray<{ netCents: Centavos }>): Centavos {
  return invoices.reduce((max, inv) => (inv.netCents > max ? inv.netCents : max), 0 as Centavos);
}

// ─── Veredito ─────────────────────────────────────────────────────────────────
const VERDICT_META: Record<VerdictColor, {
  icon: React.ReactNode;
  label: string;
  bg: string;
  border: string;
  text: string;
}> = {
  green: {
    icon: <CheckCircle2 className="w-5 h-5" />,
    label: 'Compra segura',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/30',
    text: 'text-emerald-400',
  },
  yellow: {
    icon: <AlertTriangle className="w-5 h-5" />,
    label: 'Atenção',
    bg: 'bg-yellow-500/10',
    border: 'border-yellow-500/30',
    text: 'text-yellow-400',
  },
  red: {
    icon: <XCircle className="w-5 h-5" />,
    label: 'Compra arriscada',
    bg: 'bg-rose-500/10',
    border: 'border-rose-500/30',
    text: 'text-rose-400',
  },
};

// ─── Props ─────────────────────────────────────────────────────────────────────
interface Props {
  availableCents?: number | null;
  transactions: Transaction[];
  balances: Partial<ModuleBalances> | null;
  uid?: string;
  onRegisterPurchase?: (prefill: Partial<Transaction>) => void;
  creditCards?: CreditCardWithMetrics[];
}

// ─── Componente principal ──────────────────────────────────────────────────────
function MarketImpact({ uid, transactions, available, amount }: {
  uid: string; transactions: Transaction[]; available: number; amount: number;
}) {
  const { insights, loading, coverage } = useBudgets(uid, transactions, { historyComplete: true });
  if (loading || coverage !== 'ready') return null;
  const month = todayLocalISO().slice(0, 7);
  const budget = insights.find(b => b.month === month && b.category.trim().toLowerCase() === MARKET_BUDGET_CATEGORY.toLowerCase());
  if (!budget) return null;
  const impact = marketCashImpact(available, budget.limitCents - Math.max(0, budget.spentCents), amount);
  return impact ? <p className="text-sm leading-relaxed text-quantum-fg">{impact}</p> : null;
}

export default function PurchaseSimulator({ uid, transactions, availableCents = null, balances, onRegisterPurchase, creditCards }: Props) {
  const { isPrivacyMode } = usePrivacy();
  const [compareMarket, setCompareMarket] = useState(false);
  const fieldId = useId();

  // ── Inputs ──────────────────────────────────────────────────────────────────
  const [priceRaw, setPriceRaw]           = useState('');
  const [installments, setInstallments]   = useState(1);
  const [closingDay, setClosingDay]       = useState(10);
  const [purchaseDate, setPurchaseDate]   = useState(() => todayLocalISO());
  const [incomeRaw, setIncomeRaw]         = useState('');
  const [committedRaw, setCommittedRaw]   = useState('');
  const [cdiRateStr, setCdiRateStr]       = useState(DEFAULT_CDI_MONTHLY_STR);
  const [discountStr, setDiscountStr]     = useState('');
  const [commitLimitPct, setCommitLimitPct] = useState(30);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [description, setDescription]       = useState('');
  const [category, setCategory]             = useState('Outros');

  // Confirmação humana da ação do agente (FASE H)
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { status: agentStatus, error: agentError, runAction, reset: resetAgent } = useAgentAction();

  // Saldo vem do contexto financeiro
  const balanceCents = useMemo<Centavos>(() => {
    const raw = balances?.geral?.saldo ?? 0;
    try { return toCentavos(raw); } catch { return 0 as Centavos; }
  }, [balances]);

  // Cartão selecionado (dados reais da FASE C)
  const selectedCard = useMemo(
    () => (creditCards ?? []).find(c => c.id === selectedCardId) ?? null,
    [creditCards, selectedCardId],
  );

  // ── Simulação ────────────────────────────────────────────────────────────────
  const result = useMemo<PurchaseSimulatorResult | null>(() => {
    const price = parseBrlInput(priceRaw);
    if (!price || price <= 0) return null;

    const monthlyIncome = parseBrlInput(incomeRaw) ?? undefined;
    const cdi = parsePercentInput(cdiRateStr);
    const discount = parsePercentInput(discountStr) ?? 0;

    // Quando um cartão é selecionado: usa dados reais; caso contrário, fallback manual.
    const effectiveClosingDay = selectedCard?.closingDay ?? closingDay;
    // Comprometimento é mensal: a maior fatura futura, não a soma de todas.
    const committed = selectedCard
      ? largestFutureInvoiceCents(selectedCard.metrics.futureInvoices)
      : (parseBrlInput(committedRaw) ?? 0 as Centavos);
    const cardEffectiveLimitCents = selectedCard?.metrics.effectiveAvailableCents;

    return simulatePurchase({
      priceCents:            price,
      installments,
      closingDay:            effectiveClosingDay,
      purchaseDateISO:       purchaseDate,
      currentBalanceCents:   balanceCents,
      ...(monthlyIncome !== undefined ? { monthlyIncomeCents: monthlyIncome } : {}),
      commitmentLimitPct:    commitLimitPct / 100,
      currentCommittedCents: committed,
      cdiMonthlyRate:        cdi !== null && cdi > 0 ? cdi : DEFAULT_CDI_MONTHLY,
      cashDiscountPct:       discount,
      ...(cardEffectiveLimitCents !== undefined ? { cardEffectiveLimitCents } : {}),
    });
  }, [priceRaw, installments, closingDay, purchaseDate, balanceCents, incomeRaw, committedRaw, cdiRateStr, discountStr, commitLimitPct, selectedCard]);

  // Caminho FORMULÁRIO: pré-preenche e abre o TransactionForm (parcelado e fallback).
  const handleRegisterViaForm = useCallback(() => {
    const price = parseBrlInput(priceRaw);
    if (!price || !onRegisterPurchase) return;
    setConfirmOpen(false);
    onRegisterPurchase({
      description: description.trim() || 'Compra simulada',
      type: 'saida',
      value_cents: price,
      category,
      date: purchaseDate,
      source: 'manual',
      ...(installments > 1 ? { installmentCount: installments } : {}),
    });
  }, [priceRaw, description, category, purchaseDate, installments, onRegisterPurchase]);

  // Caminho ASSISTENTE: à vista, server-trusted, com confirmação humana + trilha de auditoria.
  const canUseAgent = !!result && !!parseBrlInput(priceRaw) && description.trim().length > 0;

  const openAgentConfirm = useCallback(() => {
    // Parcelado é decisão de produto do servidor: roteia direto ao formulário (sem round-trip).
    if (installments > 1) {
      handleRegisterViaForm();
      return;
    }
    resetAgent();
    setConfirmOpen(true);
  }, [installments, handleRegisterViaForm, resetAgent]);

  const confirmAgentAction = useCallback(async () => {
    const price = parseBrlInput(priceRaw);
    if (!price || !result) return;
    const proposal: ActionProposal = {
      kind: 'register_purchase',
      status: 'pending',
      payload: {
        description: description.trim(),
        amountCents: price,
        date: purchaseDate,
        category: category.trim() || 'Outros',
        ...(selectedCardId ? { cardId: selectedCardId } : {}),
      },
    };
    try {
      await runAction(proposal, {
        intent: 'simulate_purchase',
        question: `Registrar a compra "${description.trim()}" de ${formatBRL(price)} à vista?`,
        toolsUsed: ['purchaseSimulator'],
        simulationResult: {
          verdict: result.verdict,
          totalCostCents: result.totalCostCents,
          effectiveLimitAfterCents: result.effectiveLimitAfterCents,
        },
      });
      toast.success('Compra registrada pelo assistente.', { icon: '✨' });
      setConfirmOpen(false);
      setPriceRaw('');
      setDescription('');
    } catch {
      // Erro fica visível no sheet (com rota ao formulário quando aplicável).
    }
  }, [priceRaw, result, description, category, purchaseDate, selectedCardId, runAction]);

  const mask = '•••••';
  const showValue = (cents: number) =>
    isPrivacyMode ? mask : formatBRL(cents);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 300, damping: 28 }}
      className="space-y-6"
    >
      {/* Cabeçalho */}
      <ModuleHeader icon={ShoppingCart} title="Simulador de Compra" subtitle="Posso comprar isso agora?" />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* ── Painel de entrada ─────────────────────────────────────── */}
        <div className={`${moduleCard} p-4 space-y-4`}>
          <h2 className="text-xs font-semibold text-quantum-fgMuted pb-2 border-b border-quantum-border flex items-center gap-2">
            <CreditCard className="w-3.5 h-3.5" /> Dados da Compra
          </h2>

          {/* Valor */}
          <div className="space-y-1.5">
            <label htmlFor={`${fieldId}-price`} className="text-xs font-semibold text-quantum-fg">Valor da compra (R$)</label>
            <input
              id={`${fieldId}-price`}
              type="text"
              inputMode="decimal"
              placeholder="0,00"
              value={priceRaw}
              onChange={e => setPriceRaw(e.target.value)}
              className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
            />
          </div>

          {!isPrivacyMode && uid && availableCents !== null && purchaseDate === todayLocalISO() && (
            <details className="col-span-full text-sm" open={compareMarket} onToggle={event => setCompareMarket(event.currentTarget.open)}>
              <summary className="cursor-pointer py-3 text-quantum-accent">Comparar com Alimentação à vista</summary>
              {compareMarket && <MarketImpact uid={uid} transactions={transactions} available={availableCents} amount={parseBrlInput(priceRaw) ?? 0} />}
              <p className="text-xs text-quantum-fgMuted">Usa o preço informado, sem desconto ou parcelas. Requer preço positivo e orçamento de Alimentação neste mês.</p>
            </details>
          )}

          {/* Parcelas */}
          <div className="space-y-1.5">
            <label htmlFor={`${fieldId}-inst`} className="text-xs font-semibold text-quantum-fg">Parcelas</label>
            <select
              id={`${fieldId}-inst`}
              value={installments}
              onChange={e => setInstallments(Number(e.target.value))}
              className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(n => (
                <option key={n} value={n}>{n === 1 ? 'À vista' : `${n}x`}</option>
              ))}
            </select>
          </div>

          {/* O veredito sai com valor e parcelas; o resto só refina. */}
          <details className="border-t border-quantum-border pt-1">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-quantum-accent">
              Mais opções
              <span className="block text-xs font-normal text-quantum-fgMuted">Cartão, data, renda, CDI e desconto à vista</span>
            </summary>
            <div className="space-y-4 pt-2">
          {/* Seletor de cartão — visível apenas se houver cartões cadastrados */}
          {creditCards && creditCards.length > 0 && (
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-card`} className="text-xs font-semibold text-quantum-fg flex items-center gap-1">
                <CreditCard className="w-3 h-3" /> Cartão de crédito
              </label>
              <select
                id={`${fieldId}-card`}
                value={selectedCardId ?? ''}
                onChange={e => setSelectedCardId(e.target.value || null)}
                className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
              >
                <option value="">Manual (sem cartão)</option>
                {creditCards.map(card => (
                  <option key={card.id} value={card.id}>
                    {card.name} — efetivo {isPrivacyMode ? '•••••' : formatBRL(card.metrics.effectiveAvailableCents)}
                  </option>
                ))}
              </select>
              {selectedCard && (
                <p className="text-xs text-quantum-accent flex items-center gap-1">
                  <Info className="w-3 h-3" />
                  Dados reais · fechamento dia {selectedCard.closingDay} · comprometido futuro {isPrivacyMode ? mask : formatBRL(selectedCard.metrics.committedFutureCents)}
                </p>
              )}
            </div>
          )}

          {/* Data e fechamento */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-pdate`} className="text-xs font-semibold text-quantum-fg flex items-center gap-1">
                <CalendarDays className="w-3 h-3" /> Data da compra
              </label>
              <input
                id={`${fieldId}-pdate`}
                type="date"
                value={purchaseDate}
                onChange={e => setPurchaseDate(e.target.value)}
                className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-closing`} className="text-xs font-semibold text-quantum-fg">
                Dia de fechamento{selectedCard ? ' (cartão)' : ''}
              </label>
              <input
                id={`${fieldId}-closing`}
                type="number"
                min={1}
                max={31}
                value={selectedCard?.closingDay ?? closingDay}
                onChange={e => setClosingDay(Math.max(1, Math.min(31, Number(e.target.value))))}
                readOnly={!!selectedCard}
                className={`w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg focus:outline-none transition-colors ${selectedCard ? 'opacity-60 cursor-not-allowed' : 'focus:ring-2 focus:ring-blue-500/50'}`}
              />
            </div>
          </div>

          <h2 className="text-xs font-semibold text-quantum-fgMuted pb-2 pt-1 border-b border-quantum-border flex items-center gap-2">
            <Info className="w-3.5 h-3.5" /> Contexto Financeiro (opcional)
          </h2>

          {/* Renda e já comprometido */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-income`} className="text-xs font-semibold text-quantum-fg">Renda mensal (R$)</label>
              <input
                id={`${fieldId}-income`}
                type="text"
                inputMode="decimal"
                placeholder="ex: 5000"
                value={incomeRaw}
                onChange={e => setIncomeRaw(e.target.value)}
                className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-committed`} className="text-xs font-semibold text-quantum-fg">Parcelas por mês já assumidas (R$)</label>
              {selectedCard ? (
                <div className="flex items-center justify-between bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5">
                  <span className="text-xs text-quantum-fgMuted">Maior fatura futura</span>
                  <span className="text-sm font-mono font-semibold text-quantum-fgMuted">
                    {isPrivacyMode ? mask : formatBRL(largestFutureInvoiceCents(selectedCard.metrics.futureInvoices))}
                  </span>
                </div>
              ) : (
                <input
                  id={`${fieldId}-committed`}
                  type="text"
                  inputMode="decimal"
                  placeholder="ex: 800"
                  value={committedRaw}
                  onChange={e => setCommittedRaw(e.target.value)}
                  className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
                />
              )}
            </div>
          </div>

          {/* Limite % e CDI */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-limitpct`} className="text-xs font-semibold text-quantum-fg">Limite comprometimento (%)</label>
              <input
                id={`${fieldId}-limitpct`}
                type="number"
                min={5}
                max={80}
                value={commitLimitPct}
                onChange={e => setCommitLimitPct(Math.max(5, Math.min(80, Number(e.target.value))))}
                className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-cdi`} className="text-xs font-semibold text-quantum-fg">CDI mensal (%)</label>
              <input
                id={`${fieldId}-cdi`}
                type="text"
                inputMode="decimal"
                placeholder={DEFAULT_CDI_MONTHLY_STR}
                value={cdiRateStr}
                onChange={e => setCdiRateStr(e.target.value)}
                className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
              />
              <p className="text-xs text-quantum-fgMuted">Padrão: {DEFAULT_CDI_REFERENCIA}</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${fieldId}-discount`} className="text-xs font-semibold text-quantum-fg">Desconto à vista (%)</label>
            <input
              id={`${fieldId}-discount`}
              type="text"
              inputMode="decimal"
              placeholder="ex: 5"
              value={discountStr}
              onChange={e => setDiscountStr(e.target.value)}
              className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
            />
          </div>

            </div>
          </details>

          {/* Saldo / Limite efetivo (informativo) */}
          <div className="flex items-center justify-between pt-1 text-xs text-quantum-fgMuted border-t border-quantum-border">
            {selectedCard ? (
              <>
                <span>Limite efetivo do cartão</span>
                <span className="font-mono font-semibold text-quantum-fgMuted">
                  {isPrivacyMode ? mask : formatBRL(selectedCard.metrics.effectiveAvailableCents)}
                </span>
              </>
            ) : (
              <>
                <span>Saldo disponível atual</span>
                <span className="font-mono font-semibold text-quantum-accent">
                  {isPrivacyMode ? mask : formatBRL(balanceCents)}
                </span>
              </>
            )}
          </div>
        </div>

        {/* ── Painel de resultado ────────────────────────────────────── */}
        <div className="flex min-w-0 flex-col [&>*]:grow">
          <AnimatePresence mode="wait">
            {!result ? (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className={`${moduleCard} p-8 flex flex-col items-center justify-center gap-3 text-quantum-fgMuted min-h-[160px]`}
              >
                <ShoppingCart className="w-10 h-10 opacity-30" />
                <p className="text-sm text-center">Informe o valor da compra para ver o veredito</p>
              </motion.div>
            ) : (
              <motion.div
                key="result"
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ type: 'spring', stiffness: 340, damping: 28 }}
                className="space-y-4"
              >
                {/* Veredito */}
                {(() => {
                  const meta = VERDICT_META[result.verdict];
                  return (
                    <div className={`rounded-xl border ${meta.bg} ${meta.border} p-4 space-y-3`}>
                      <div className={`flex items-center gap-3 ${meta.text}`}>
                        {meta.icon}
                        <span className="text-base font-semibold">{meta.label}</span>
                      </div>
                      <ul className="space-y-1.5">
                        {result.verdictReasons.map((r, i) => (
                          <li key={i} className="flex items-start gap-2 text-sm text-quantum-fg">
                            <span className={`mt-0.5 shrink-0 ${meta.text}`}>•</span>
                            <span>{r}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}

                {/* Métricas */}
                <div className={`${moduleCard} p-4 space-y-3`}>
                  <h2 className="text-xs font-semibold text-quantum-fgMuted pb-2 border-b border-quantum-border">
                    Resumo Financeiro
                  </h2>
                  {[
                    {
                      label: 'Valor da parcela',
                      value: showValue(result.installmentAmountCents),
                      sub: installments > 1 ? `${installments}x` : 'à vista',
                    },
                    {
                      label: 'Custo total',
                      value: showValue(result.totalCostCents),
                    },
                    ...(selectedCard ? [{
                      label: 'Limite efetivo após compra',
                      value: showValue(result.effectiveLimitAfterCents),
                    }] : [{
                      label: '% comprometido (após)',
                      value: result.limitUsagePct > 0
                        ? formatPercent(result.limitUsagePct * 100, 1)
                        : '—',
                    }]),
                    ...(result.investmentGainCents !== undefined ? [{
                      label: 'Rendimento no CDI (líquido de IR)',
                      value: showValue(result.investmentGainCents),
                    }] : []),
                    ...(result.cashPriceWithDiscountCents < result.cashPriceCents ? [{
                      label: 'À vista com desconto',
                      value: showValue(result.cashPriceWithDiscountCents),
                    }] : []),
                    ...(result.investmentNetAdvantage !== undefined && result.investmentNetAdvantage !== 0 ? [{
                      label: result.investmentNetAdvantage > 0 ? 'Parcelar economiza' : 'À vista economiza',
                      value: showValue(Math.abs(result.investmentNetAdvantage)),
                      highlight: true,
                    }] : []),
                  ].map(({ label, value, sub, highlight }) => (
                    <div key={label} className="flex items-center justify-between gap-2">
                      <span className="text-xs text-quantum-fgMuted">{label}</span>
                      <div className="text-right">
                        <span className={`text-sm font-mono font-semibold ${highlight ? 'text-emerald-400' : 'text-quantum-fg'}`}>
                          {value}
                        </span>
                        {sub && <span className="text-xs text-quantum-fgMuted ml-1">{sub}</span>}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Impacto nas faturas */}
                {result.invoiceImpact.length > 0 && (
                  <div className={`${moduleCard} p-4 space-y-3`}>
                    <h2 className="text-xs font-semibold text-quantum-fgMuted pb-2 border-b border-quantum-border flex items-center gap-2">
                      <TrendingUp className="w-3.5 h-3.5" /> Impacto nas Faturas
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      {result.invoiceImpact.map(({ competencia, additionalCents }) => (
                        <div
                          key={competencia}
                          className="flex flex-col items-center bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2 min-w-[80px]"
                        >
                          <span className="text-xs text-quantum-fgMuted font-semibold">
                            {formatCompetencia(competencia)}
                          </span>
                          <span className="text-xs font-mono font-semibold text-quantum-fgMuted mt-0.5">
                            {isPrivacyMode ? mask : `+ ${formatBRL(additionalCents)}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Registrar — assistente (à vista) + formulário */}
                {onRegisterPurchase && (
                  <div className="space-y-2">
          {/* Só fazem falta para registrar a compra */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-desc`} className="text-xs font-semibold text-quantum-fg">Descrição</label>
              <input
                id={`${fieldId}-desc`}
                type="text"
                placeholder="ex: Notebook"
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${fieldId}-cat`} className="text-xs font-semibold text-quantum-fg">Categoria</label>
              <input
                id={`${fieldId}-cat`}
                type="text"
                placeholder="Outros"
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full bg-quantum-bg border border-quantum-border rounded-lg px-3 py-2.5 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors"
              />
            </div>
          </div>

                    <button
                      type="button"
                      onClick={openAgentConfirm}
                      disabled={!canUseAgent}
                      className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-quantum-bgSecondary hover:bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted font-semibold text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Sparkles className="w-4 h-4" />
                      {installments > 1 ? 'Registrar compra parcelada' : 'Registrar com o Assistente'}
                    </button>
                    <button
                      type="button"
                      onClick={handleRegisterViaForm}
                      className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-transparent hover:bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted hover:text-quantum-fg font-medium text-xs transition-colors"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      Registrar pelo formulário
                    </button>
                    {!canUseAgent && installments === 1 && (
                      <p className="text-xs text-quantum-fgMuted text-center">
                        Informe uma descrição para registrar com o assistente.
                      </p>
                    )}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <p className="text-xs text-quantum-fgMuted text-center px-4 leading-relaxed">
        Simulação baseada nos dados inseridos · Não constitui aconselhamento financeiro.
        CDI estimado em {cdiRateStr}% a.m. (confira a taxa atual) · rendimento com IR regressivo · Saldo via dados do sistema.
      </p>

      {/* Confirmação humana da ação do assistente (FASE H) */}
      <ActionConfirmationSheet
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void confirmAgentAction()}
        title="Registrar compra"
        question={`Confirmar o registro de "${description.trim() || 'compra'}" à vista?`}
        rows={[
          { label: 'Valor', value: formatBRL(parseBrlInput(priceRaw) ?? 0), emphasis: true },
          { label: 'Data', value: purchaseDate.split('-').reverse().join('/') },
          { label: 'Categoria', value: category.trim() || 'Outros' },
          { label: 'Cartão', value: selectedCard?.name ?? 'Sem cartão' },
        ]}
        status={agentStatus}
        error={agentError}
        confirmLabel="Registrar compra"
        successMessage="Compra registrada pelo assistente."
        route={{
          reason: 'use_installment_form',
          label: 'Abrir formulário de compra parcelada',
          onClick: handleRegisterViaForm,
        }}
      />
    </motion.div>
  );
}
