import type { Continuation, PurchaseReference } from './continuity';
import Decimal from 'decimal.js';
import { simulatePurchase } from '../../lib/purchaseSimulator';
import { invoiceDueDateISO } from '../../lib/cardProjection';
import { formatBRL, toCentavos } from '../../shared/types/money';
import { addMonths, type MonthlyDebts } from '../bills/monthlyDebt';
import type { SpendingPowerSnapshot } from '../ai-chat/spendingPowerAnswer';
import { dateBR, fold, unavailable, type DecisionContext } from './decisions';

export function validPower(p: SpendingPowerSnapshot | null | undefined): p is SpendingPowerSnapshot {
  return !!p && [p.availableCents,p.saldoCents,p.pendingCommitmentsCents,p.cardInvoiceCents].every(Number.isSafeInteger)
    && p.availableCents === p.saldoCents - p.pendingCommitmentsCents - p.cardInvoiceCents;
}

const ask = 'Informe um único valor total e a forma de pagamento. Por exemplo, “Posso comprar por R$ 1.200 à vista?” ou “Posso comprar por R$ 1.200 em 6x sem juros?”.';
function priceOf(query: string, match: RegExpExecArray | null) {
  const rest = match ? query.replace(match[0], ' ') : query;
  const price = /(?:r\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d{1,9})(?:,\d{1,2})?)\s*(mil\b)?/.exec(rest);
  if (!price?.[1] || /[\d+-]/.test(rest.replace(price[0], ''))
    || /\b(?:amanha|semana|proximo|futuro|mes que vem|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|milhao|milhoes|dolares|parcelas? de)\b/.test(query)) return null;
  const prefix = rest.slice(0,price.index).trimEnd();
  const suffix = rest.slice(price.index + price[0].length).trimStart();
  if (/\b(?:x|vezes|parcelas?)\s+de\b|\d\s*x\s*de\b|\d\s*(?:kg|gb|tb|polegadas|km|k|meses)\b|[$€£]/.test(query.replace('r$', ''))
    || (!price[0].startsWith('r$') && !price[2] && !/^(?:real|reais)\b/.test(suffix) && !/\b(?:por|de|gastar|pagar)$/.test(prefix))) return null;
  const total = new Decimal(price[1].replace(/\./g, '').replace(',', '.'));
  return toCentavos(price[2] ? total.times(1000) : total);
}

export async function purchaseAnswer(text: string, context: DecisionContext, power: SpendingPowerSnapshot | null | undefined,
  obligations: () => Promise<MonthlyDebts>, follow?: Continuation | null, onPurchase?: (reference: PurchaseReference) => void) {
  const query = follow ? (follow.installments === null ? 'a vista' : follow.installments + 'x') : fold(text);
  if (/\b(?:financiar|financiamento|entrada|com juros|por mes|ao mes|cada|de juros|desconto)\b|%/.test(query))
    return 'Para comparar financiamento e compra à vista preciso do preço, entrada, prazo, valor das parcelas e custos adicionais. Não vou presumir juros zero.';
  const match = /\b(?:em\s+)?(\d{1,3})\s*(?:x|vezes|parcelas?)\b/.exec(query);
  const count = match ? Number(match[1]) : 1;
  const amount = follow?.reference.amount ?? priceOf(query, match);
  if (!amount || count < 1 || count > 120 || amount < count || amount > 99999999999) return ask;
  if (!validPower(power)) return unavailable;
  const cash = /\b(?:a vista|pix|dinheiro|debito)\b/.test(query);
  if (cash && (match || /\b(?:credito|cartao)\b/.test(query))) return ask;
  if (!match && !/\b(?:cartao|credito|parcelad[ao])\b/.test(query)) {
    onPurchase?.(follow?.reference ?? {amount});
    const remaining = power.availableCents - amount;
    return 'Se pagar ' + formatBRL(amount) + ' à vista hoje, ' +
      (remaining < 0 ? 'faltariam ' : 'sobrariam ') + formatBRL(Math.abs(remaining)) +
      ' dos ' + formatBRL(power.availableCents) + ' livres em Hoje. A fatura e os compromissos considerados ali não foram descontados de novo. A conta não prevê gastos futuros.';
  }
  if (!match && /parcelad/.test(query)) return ask;
  if (!context.cards) return unavailable;
  const active = context.cards.filter(c => c.active);
  const words = (s: string) => ' ' + fold(s).replace(/[^a-z0-9]+/g,' ').trim() + ' ';
  const named = active.filter(c => c.name.trim() && words(query).includes(words(c.name)));
  const specific = /\b(?:no|pelo|com o) (?:cartao (?:do )?)?(?!cartao\b|credito\b|em\b|por\b|sem\b)[a-z]+\b/.test(query);
  const previousCard = follow?.reference.cardId;
  const card = previousCard ? active.find(c => c.id === previousCard) : named.length === 1 ? named[0] : active.length === 1 && !specific ? active[0] : undefined;
  if (!card) return active.length ? 'Inclua o nome do cartão cadastrado junto com o valor total e as parcelas para calcular os vencimentos.' : 'Não há cartão ativo confirmado para simular os vencimentos.';
  if (![card.closingDay,card.dueDay].every(day => Number.isInteger(day) && day >= 1 && day <= 31)
    || !Number.isSafeInteger(card.metrics.effectiveAvailableCents)) return unavailable;
  const result = simulatePurchase({ priceCents: amount, installments: count, purchaseDateISO: context.today,
    closingDay: card.closingDay, currentBalanceCents: power.availableCents,
    cardEffectiveLimitCents: card.metrics.effectiveAvailableCents, cdiMonthlyRate: 0 });
  // O simulador rotula pelo fechamento. A projeção de faturas usa o mês de início.
  const dues = result.invoiceImpact.map(i => ({
    date: invoiceDueDateISO(addMonths(i.competencia,-1),card.closingDay,card.dueDay), cents: i.additionalCents,
  }));
  const first = dues[0]!, last = dues[dues.length - 1]!;
  const lines = ['No cartão ' + card.name + ', simulando hoje ' + formatBRL(amount) + ' sem juros em ' + count +
    'x de ' + formatBRL(first.cents) + (last.cents !== first.cents ? ' (última de ' + formatBRL(last.cents) + ')' : '') +
    '. Primeiro vencimento estimado em ' + dateBR(first.date) + '.'];
  const excess = amount - card.metrics.effectiveAvailableCents;
  if (excess > 0) lines.push('O total ultrapassa o limite disponível estimado em ' + formatBRL(excess) + '.');
  const months = await obligations().catch(() => null);
  const covered = dues.flatMap(d => {
    const m = months?.months.find(row => row.month === d.date.slice(0,7));
    return m ? [{ month: m.month, after: m.openCents + d.cents, before: m.openCents, estimate: m.estimatedCents }] : [];
  });
  const peak = covered.sort((a,b) => b.after - a.after)[0];
  if (peak && covered.length === count && months?.uncheckedBefore === 0) {
    lines.push('Maior compromisso em aberto entre os meses simulados em Contas a pagar (' + dateBR(peak.month) + ') passa de ' +
      formatBRL(peak.before) + ' para ' + formatBRL(peak.after) + (peak.estimate ? ', incluindo estimativas do extrato.' : '.'));
  } else lines.push('Sem cobertura de todos os vencimentos para comparar os meses.');
  lines.push('Limite de cartão não é renda. Esta simulação não garante saldo no vencimento.');
  onPurchase?.({ amount, cardId:card.id });
  return lines.join('\n\n');
}
