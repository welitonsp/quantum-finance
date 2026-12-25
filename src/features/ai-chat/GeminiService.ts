// src/features/ai-chat/GeminiService.ts
// Proxy da IA — a chave do Gemini fica exclusivamente no servidor (Cloud Functions
// no Firebase; função de borda `quantum-ai` no Supabase, escolhida no build).
import { httpsCallable } from 'firebase/functions';
import { functions }     from '../../shared/api/firebase/index';
import { DATA_BACKEND }  from '../../shared/config/backend';
import { callQuantumAiSupabase, type AiCallableName } from './quantumAiSupabase';
import { maskPII, buildSafePromptRows } from '../../shared/lib/piiMasker';
import { contextLabel, maskProseNames } from '../../shared/lib/personalText';
import {
  getUserFriendlyErrorMessage,
  logSanitizedFirebaseError,
} from '../../shared/lib/firebaseErrorHandling';
import type { Transaction } from '../../shared/types/transaction';
import type { RecurringTask } from '../../shared/types/transaction';
import { getTransactionAbsCentavos } from '../../utils/transactionUtils';
import { fromCentavos, toCentavos } from '../../shared/types/money';
import { parseTxDate } from '../../shared/lib/txDate';

// ─── Types ────────────────────────────────────────────────────────────────────
interface FinancialContext {
  saldo?:          number;
  entradas?:       number;
  saidas?:         number;
  transactions?:   Transaction[];
  recurringTasks?: RecurringTask[];
  currentMonth?:   number;
  currentYear?:    number;
}

interface CategorizeResult {
  id:       string;
  category?: string;
}

interface AnomalyResult {
  cat:     string;
  current: number;
  avg:     number;
  delta:   number;
}

// ─── Mensagem de erro da IA ──────────────────────────────────────────────────
type AiErrorOperation = 'callable_ai_chat' | 'callable_ai_report' | 'callable_ai_briefing';

/**
 * Quando o servidor avisa que a IA gratuita do Google está ocupada (reason
 * 'provider_busy'), mostra o aviso dele; os demais erros seguem a mensagem
 * genérica de sempre.
 */
export function aiErrorMessage(error: unknown, operation: AiErrorOperation): string {
  // Formato do QuantumAiError (quantumAiSupabase.ts), lido sem instanceof.
  const e = error as { reason?: unknown; message?: unknown } | null;
  if (e && e.reason === 'provider_busy' && typeof e.message === 'string' && e.message.trim()) {
    return e.message;
  }
  return getUserFriendlyErrorMessage(error, operation);
}

// ─── Transporte da IA (escolhido no build) ───────────────────────────────────
type AiCall = (name: AiCallableName, data: Record<string, unknown>, timeoutSeconds: number) => Promise<unknown>;

const callAiFirebase: AiCall = async (name, data, timeoutSeconds) => {
  const fn = httpsCallable(functions, name, { timeout: timeoutSeconds * 1000 });
  return (await fn(data)).data;
};

const callAi: AiCall = DATA_BACKEND === 'supabase' ? callQuantumAiSupabase : callAiFirebase;

export const FINANCIAL_CONTEXT_MAX_ROWS = 50;

function buildFinancialPromptContext({
  saldo = 0,
  entradas = 0,
  saidas = 0,
  transactions = [],
  recurringTasks = [],
  currentMonth,
  currentYear,
}: FinancialContext) {
  const now = new Date();
  return {
    saldo, entradas, saidas,
    currentMonth: currentMonth ?? now.getMonth() + 1,
    currentYear: currentYear ?? now.getFullYear(),
    // Chat e auditoria não precisam dos IDs usados na categorização em lote.
    transactions: buildSafePromptRows(transactions.slice(0, FINANCIAL_CONTEXT_MAX_ROWS))
      .map(({ date, value_cents, type, category, description }) => ({
        date, value_cents, type, category, description,
      })),
    recurringTasks: recurringTasks.slice(0, FINANCIAL_CONTEXT_MAX_ROWS).map(t => ({
      description: contextLabel(maskPII(t.description ?? '')),
      value_cents: t.value_cents ?? toCentavos(t.value ?? 0),
      type: t.type ?? 'saida',
      category: t.category ?? 'Outros',
      dueDay: t.dueDay,
      active: t.active,
    })),
  };
}

export class GeminiService {

  // ── MOTOR 1 — Categorização Automática em Batch ───────────────────────────
  static async categorizeTransactionsBatch(
    transactions: Pick<Transaction, 'id' | 'description'>[],
    /** Nomes das categorias criadas pela pessoa, para a IA poder sugeri-las. */
    userCategories: readonly string[] = [],
  ): Promise<CategorizeResult[]> {
    if (!transactions?.length) return [];

    const safeRows = buildSafePromptRows(transactions, 'categorize');
    const categories = [...new Set(userCategories.map(name => name.trim()).filter(Boolean))];
    try {
      const result = await callAi(
        'categorizeTransactionsBatch',
        categories.length > 0 ? { transactions: safeRows, categories } : { transactions: safeRows },
        30,
      );
      return Array.isArray(result) ? (result as CategorizeResult[]) : [];
    } catch (error) {
      logSanitizedFirebaseError('callable_ai_category', error);
      return [];
    }
  }

  // ── MOTOR 2 — Auditor / CFO Pessoal ──────────────────────────────────────
  static async getFinancialAdvice(
    message:          string,
    financialContext: FinancialContext
  ): Promise<string> {
    const maskedContext = buildFinancialPromptContext(financialContext);

    try {
      const result = await callAi('chatWithQuantumAI', { prompt: maskProseNames(maskPII(message)), financialContext: maskedContext }, 60);
      const data   = result as { reply?: string } | null;
      return data?.reply ?? '⚠️ Resposta vazia do servidor.';
    } catch (error) {
      logSanitizedFirebaseError('callable_ai_chat', error);
      return aiErrorMessage(error, 'callable_ai_chat');
    }
  }

  // ── MOTOR 3 — Relatório de Auditoria Pró-Activa ────────────────────────────
  static async generateAuditReport(financialContext: FinancialContext): Promise<string> {
    const maskedContext = buildFinancialPromptContext(financialContext);

    try {
      const result = await callAi('generateAuditReport', { financialContext: maskedContext }, 60);
      const data   = result as { reply?: string } | null;
      return data?.reply ?? '⚠️ Relatório vazio.';
    } catch (error) {
      logSanitizedFirebaseError('callable_ai_report', error);
      return aiErrorMessage(error, 'callable_ai_report');
    }
  }

  // ── MOTOR 4 — Briefing Proativo por Período ───────────────────────────────
  static async generateProactiveBriefing(
    kpis:           { totalBalance: number; totalIncome: number; totalExpense: number },
    categoryData:   { name: string; value: number }[],
    timeRange:      string,
    forecast?:      { projectedBalance: number; minBalance: number; health: string },
    budgetContext?: string
  ): Promise<string> {
    const rangeLabel: Record<string, string> = {
      '7d': 'últimos 7 dias', '30d': 'últimos 30 dias',
      '90d': 'últimos 90 dias', 'all': 'todo o período disponível',
    };
    const periodo = rangeLabel[timeRange] ?? timeRange;

    const retencao = kpis.totalIncome > 0
      ? `${(((kpis.totalIncome - kpis.totalExpense) / kpis.totalIncome) * 100).toFixed(1)}%`
      : 'indisponível (sem receita registrada)';

    const topCats = categoryData.slice(0, 5)
      .map(c => `${c.name} (R$ ${c.value.toFixed(2)})`)
      .join(', ') || 'nenhuma despesa registrada';

    const forecastBlock = forecast ? [
      ``,
      `DADOS PREDITIVOS (próximos 30 dias):`,
      `• Saldo projetado ao final: R$ ${forecast.projectedBalance.toFixed(2)}`,
      `• Pior saldo previsto:      R$ ${forecast.minBalance.toFixed(2)}`,
      `• Saúde financeira:        ${forecast.health}`,
      ...(forecast.minBalance < 0 ? [
        `• CRÍTICO: modelo prevê caixa NEGATIVO. Corte imediato de gastos necessário.`,
      ] : []),
    ] : [];

    const budgetBlock = budgetContext ? [
      ``,
      `ALERTA DE ORÇAMENTOS:`,
      budgetContext,
    ] : [];

    const prompt = [
      `Você é um CFO pessoal especialista em finanças pessoais brasileiras.`,
      `Analise os dados financeiros reais do usuário referentes aos ${periodo}:`,
      ``,
      `DADOS HISTÓRICOS DO PERÍODO:`,
      `• Movimento líquido acumulado dos lançamentos (não é saldo bancário): R$ ${kpis.totalBalance.toFixed(2)}`,
      `• Receitas no período:   R$ ${kpis.totalIncome.toFixed(2)}`,
      `• Despesas no período:   R$ ${kpis.totalExpense.toFixed(2)}`,
      `• Taxa de retenção:      ${retencao}`,
      `• Maiores categorias de gasto: ${topCats}`,
      ...forecastBlock,
      ...budgetBlock,
      ``,
      `PRIORIDADE TÁTICA (ordem obrigatória):`,
      `1. Risco de saldo negativo (Crítico) — máxima prioridade.`,
      `2. Orçamentos excedidos (DANGER) — alerte e sugira corte na categoria específica.`,
      `3. Orçamentos próximos do limite (WARNING) — avise e recomende cautela.`,
      ``,
      `REGRA DE NÃO CONTRADIÇÃO: A matemática do sistema é SOBERANA. Use os dados fornecidos apenas para explicar a situação e sugerir uma ação prática. NUNCA contradiga o estado calculado — se o saldo projetado for negativo ou o orçamento estourar, a situação NÃO está sob controle.`,
      ``,
      `Escreva um briefing financeiro executivo em português (pt-BR), em exatamente 2 ou 3 frases curtas.`,
      `Tom: direto e acionável. Não use markdown, listas, asteriscos ou emojis. Não repita números literalmente — interprete-os.`,
    ].join('\n');

    try {
      const result = await callAi('chatWithQuantumAI', {
        prompt,
        financialContext: {
          saldo:    kpis.totalBalance,
          entradas: kpis.totalIncome,
          saidas:   kpis.totalExpense,
        },
      }, 30);
      const data = result as { reply?: string } | null;
      const text = data?.reply?.trim() ?? '';
      if (!text) throw new Error('Resposta vazia');
      return text;
    } catch (error) {
      logSanitizedFirebaseError('callable_ai_briefing', error);
      throw new Error(aiErrorMessage(error, 'callable_ai_briefing'));
    }
  }

  // ── MOTOR 5 — Detecção Local de Anomalias (100% cliente) ──────────────────
  static detectAnomalies(
    currentMonthTxs: Transaction[] = [],
    historicalTxs:   Transaction[] = [],
    threshold        = 25
  ): AnomalyResult[] {
    try {
      const byMonth: Record<string, Record<string, number>> = {};
      historicalTxs.forEach(tx => {
        if (tx.type !== 'saida' && tx.type !== 'despesa') return;
        const d   = parseTxDate(tx.date ?? '');
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        if (!byMonth[key]) byMonth[key] = {};
        const cat = tx.category ?? 'Outros';
        byMonth[key]![cat] = (byMonth[key]![cat] ?? 0) + fromCentavos(getTransactionAbsCentavos(tx));
      });

      const months = Object.values(byMonth);
      if (!months.length) return [];

      const avgByCat: Record<string, number | number[]> = {};
      months.forEach(m => {
        Object.entries(m).forEach(([cat, val]) => {
          if (!avgByCat[cat]) avgByCat[cat] = [];
          (avgByCat[cat] as number[]).push(val);
        });
      });
      Object.keys(avgByCat).forEach(cat => {
        const vals = avgByCat[cat] as number[];
        avgByCat[cat] = vals.reduce((a, b) => a + b, 0) / vals.length;
      });

      const currentByCat: Record<string, number> = {};
      currentMonthTxs.forEach(tx => {
        if (tx.type !== 'saida' && tx.type !== 'despesa') return;
        const cat = tx.category ?? 'Outros';
        currentByCat[cat] = (currentByCat[cat] ?? 0) + fromCentavos(getTransactionAbsCentavos(tx));
      });

      return Object.entries(currentByCat)
        .map(([cat, current]) => {
          const avg   = avgByCat[cat] as number | undefined ?? 0;
          if (avg === 0) return null;
          const delta = ((current - avg) / avg) * 100;
          if (Math.abs(delta) < threshold) return null;
          return { cat, current, avg, delta: Math.round(delta) };
        })
        .filter((x): x is AnomalyResult => x !== null)
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    } catch (error) {
      logSanitizedFirebaseError('unknown_operation', error);
      return [];
    }
  }
}
