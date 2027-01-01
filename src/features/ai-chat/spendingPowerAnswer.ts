import type { SpendingPower } from '../../hooks/useSpendingPower';
export type SpendingPowerSnapshot = Pick<SpendingPower, 'availableCents' | 'saldoCents' | 'pendingCommitmentsCents' | 'cardInvoiceCents' | 'reservedCents' | 'debtCommitmentsCents' | 'commitmentsIssue'>;
import { formatBRL } from '../../shared/types/money';

export type SpendingQuestionKind = 'today' | 'future' | 'purchase';

/** Consulta de leitura local: não é autorização de compra nem projeção de longo prazo. */
export function spendingQuestionKind(text: string, followUp = false): SpendingQuestionKind | null {
  const query = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const explicit = /\b(?:posso gastar|quanto (?:ainda )?posso gastar|quanto (?:tenho|sobra) (?:livre|disponivel) (?:para|pra) gastar|saldo livre para gastar)\b/.test(query);
  const continuation = followUp && /^(?:(?:e|mas)\s+)?(?:amanha|depois|projecao|no futuro|mes que vem|proximo mes|quanto (?:posso|sobra|tenho livre)|r\$|\d|a prazo|parcel|divida)/.test(query);
  if (!explicit && !continuation) return null;
  if (/\b(?:amanha|projecao|futuro|daqui|semana que vem|mes que vem|ano que vem|proxim[oa]s? (?:mes|meses|semana|semanas|ano|anos|dias)|em (?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro))\b/.test(query)) return 'future';
  if (/\d|r\$|\b(?:comprar|compra|divida|dividas|parcela|parcelado|parcelamento|a prazo)\b/.test(query)) return 'purchase';
  return 'today';
}

export function spendingPowerAnswer(power: SpendingPowerSnapshot | null | undefined, kind: SpendingQuestionKind = 'today'): string {
  if (kind === 'future') return 'A estimativa do painel Hoje é para o saldo disponível atual, não para uma data futura. Consulte o Gêmeo Financeiro para simular cenários, sem tratar a projeção como autorização de gasto.';
  if (kind === 'purchase') return 'Não posso confirmar uma compra, parcela ou dívida específica a partir da estimativa de Hoje. Confira os compromissos e simule a compra no Simulador de Compra; um saldo disponível estimado não garante que a despesa cabe no orçamento.';
  if (!power || power.commitmentsIssue || ![power.availableCents, power.saldoCents, power.pendingCommitmentsCents, power.cardInvoiceCents].every(Number.isSafeInteger)
    || (power.debtCommitmentsCents !== undefined && (!Number.isSafeInteger(power.debtCommitmentsCents)
      || power.debtCommitmentsCents < 0 || power.debtCommitmentsCents > power.pendingCommitmentsCents))
    || power.availableCents !== power.saldoCents - power.pendingCommitmentsCents - power.cardInvoiceCents) return 'Não foi possível confirmar quanto você pode gastar hoje. Confira as fontes no painel Hoje (saldo, histórico, contas, parcelas e faturas). Não vou estimar um valor com informações incompletas.';
  return [
    'Estimativa disponível hoje: ' + formatBRL(power.availableCents) + '.',
    'Saldo de referência: ' + formatBRL(power.saldoCents) + '.',
    ...(power.reservedCents ? ['Poupança e investimentos ficam fora da conta: ' + formatBRL(power.reservedCents) + '.'] : []),
    'Despesas fixas descontadas: ' + formatBRL(power.pendingCommitmentsCents - (power.debtCommitmentsCents ?? 0)) + '.',
    ...(power.debtCommitmentsCents ? ['Parcelas de dívidas descontadas: ' + formatBRL(power.debtCommitmentsCents) + '.'] : []),
    'Fatura descontada: ' + formatBRL(power.cardInvoiceCents) + '.',
    'Um valor zero descontado não significa inexistência de compromisso. Confira as origens em Hoje. É uma estimativa dos compromissos registrados, não uma garantia ou autorização para uma compra nem uma projeção do Gêmeo Financeiro.',
  ].join('\n\n');
}
