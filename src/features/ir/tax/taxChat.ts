/**
 * Ponte entre a aba Imposto de Renda e o chat da Quantum AI (TX01 lote 3c).
 *
 * O chat responde perguntas de imposto de renda com o resultado do MOTOR de regras,
 * nunca com conta feita pelo modelo de IA. A resposta é montada aqui, no dispositivo,
 * e não é enviada ao provedor de IA.
 *
 * A última simulação fica só em memória, presa ao titular: nada vai para o navegador
 * (localStorage/sessionStorage), banco ou logs.
 */
import { formatBRL } from '../../../shared/types/money';
import type { PayrollTaxPrefill } from './fromPayrollSummary';
import type { DocumentReview } from './reconcileIncome';
import type { AnnualResult } from './taxEngine';

export interface TaxSimulationSnapshot {
  calendarYear: number;
  fiscalYear: number | null;
  status: AnnualResult['status'];
  model: 'complete' | 'simplified';
  assessedTaxCents: number;
  paidCents: number;
  refundCents: number;
  dueCents: number;
  missingCount: number;
  comparison?: DocumentReview;
  incompleteYear?: boolean;
  payrollExempt?: PayrollTaxPrefill['exemptBreakdown'];
}

let last: { uid: string; snapshot: TaxSimulationSnapshot } | null = null;

export function snapshotFromResult(result: AnnualResult): TaxSimulationSnapshot | null {
  if (!result.best) return null;
  const minimum = result.best.minimumTax;
  return {
    calendarYear: result.calendarYear,
    fiscalYear: result.fiscalYear,
    status: result.status,
    model: result.best.model,
    assessedTaxCents: result.best.assessedTaxCents + (minimum?.additionalCents ?? 0),
    // Inclui a retenção de 10% sobre dividendos, que antecipa o imposto mínimo.
    paidCents: result.eligibleWithholdingCents + result.eligiblePrepaymentsCents +
      (minimum ? minimum.additionalCents - minimum.balanceCents : 0),
    refundCents: result.projectedRefundCents,
    dueCents: result.projectedTaxDueCents,
    missingCount: result.missingData.length,
  };
}

export function rememberTaxSimulation(uid: string, snapshot: TaxSimulationSnapshot | null): void {
  if (!uid) return;
  last = snapshot ? { uid, snapshot } : (last?.uid === uid ? null : last);
}

/** Outro titular não recebe nada. */
export function lastTaxSimulation(uid: string): TaxSimulationSnapshot | null {
  return last && last.uid === uid ? last.snapshot : null;
}

export function forgetTaxSimulations(): void {
  last = null;
}

const TAX_QUESTION =
  /\b(informe de rendimentos|imposto\s+de\s+renda|irpf|restitui[çc][ãa]o|declara[çc][ãa]o\s+(?:do\s+|de\s+)?(?:ir|imposto)|ajuste\s+anual|le[ãa]o|imposto\s+a\s+pagar|imposto\s+retido|dedu[çc][ãa]o|dedu[çc][õo]es|dedut[íi]ve(?:l|is))\b/i;

/** Pergunta sobre imposto de renda da pessoa física (não sobre ganho de capital ou DARF de ações). */
export function isTaxQuestion(text: string): boolean {
  return TAX_QUESTION.test(text ?? '');
}

const MODEL_LABEL = { complete: 'completa', simplified: 'simplificada' } as const;

export function buildTaxChatAnswer(snapshot: TaxSimulationSnapshot | null): string {
  if (!snapshot) {
    return [
      'Para responder sobre o seu imposto de renda eu uso o motor de regras da aba **Imposto de Renda** (em Remuneração), e não uma estimativa da IA.',
      'Abra **Remuneração → Imposto de Renda** e preencha os rendimentos e o imposto já retido (ou use o botão da ficha anual na Remuneração). Depois pergunte de novo que eu explico o resultado.',
    ].join('\n\n');
  }
  const year = snapshot.fiscalYear ? ` (declaração de ${snapshot.fiscalYear})` : '';
  const lines = [
    `Pela sua última simulação na aba Imposto de Renda para ${snapshot.calendarYear}${year}:`,
  ];
  const exempt = snapshot.payrollExempt;
  if (exempt && exempt.allowances > 0) {
    lines.push(`- Diárias e ajudas de custo na ficha original: ${formatBRL(exempt.allowances)}.`);
    if (exempt.ac4 > 0) lines.push(`- A AC4 de ${formatBRL(exempt.ac4)} já está nesse total, fora dos tributáveis do ajuste anual.`);
  }
  const check = snapshot.comparison;
  if (check && check.year === snapshot.calendarYear) {
    lines.push(`- Ficha original e informe de Goiás: ${check.differences} ${check.differences === 1 ? 'diferença' : 'diferenças'} e ${check.unavailable} ${check.unavailable === 1 ? 'item' : 'itens'} sem comparação.`);
    for (const action of check.actions.slice(0, 3)) lines.push('- ' + action);
    if (check.partial) lines.push('Confira os documentos antes de usar a estimativa. As diferenças não são imposto a pagar ou receber.');
  }
  if (snapshot.incompleteYear) {
    lines.push('A ficha não cobre o ano completo. Confira os meses ausentes ou não liberados antes de estimar o saldo anual.');
    return lines.join('\n');
  }
  lines.push(
    `- Melhor modalidade: **${MODEL_LABEL[snapshot.model]}**`,
    `- Imposto devido no ano: ${formatBRL(snapshot.assessedTaxCents)}`,
    `- Já pago (retido na fonte e antecipações): ${formatBRL(snapshot.paidCents)}`,
  );
  if (snapshot.refundCents > 0) lines.push(`- Restituição prevista: **${formatBRL(snapshot.refundCents)}**`);
  else if (snapshot.dueCents > 0) lines.push(`- Imposto a pagar previsto: **${formatBRL(snapshot.dueCents)}**`);
  else lines.push('- Sem restituição e sem imposto a pagar.');
  const notes = [
    `Valores calculados pelo motor de regras de ${snapshot.calendarYear} com as fontes oficiais citadas na memória de cálculo, não pela IA.`,
  ];
  if (snapshot.status !== 'complete' || snapshot.missingCount > 0) {
    notes.unshift('A simulação ainda tem dados pendentes; o resultado pode mudar quando você completar.');
  }
  notes.push('É uma simulação e não substitui a orientação de um contador.');
  return [lines.join('\n'), notes.join(' ')].join('\n\n');
}
