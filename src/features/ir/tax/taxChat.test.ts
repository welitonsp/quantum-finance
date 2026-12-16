import { afterEach, describe, expect, it } from 'vitest';
import { computeAnnualAdjustment } from './taxEngine';
import {
  buildTaxChatAnswer, forgetTaxSimulations, isTaxQuestion, lastTaxSimulation, rememberTaxSimulation, snapshotFromResult,
} from './taxChat';

// Cenário sintético, sem dados reais.
const result = computeAnnualAdjustment({
  calendarYear: 2026,
  taxableIncomeCents: 9_000_000,
  withholdingCents: 900_000,
});

afterEach(() => forgetTaxSimulations());

describe('taxChat', () => {
  it('reconhece perguntas de imposto de renda e ignora outras', () => {
    expect(isTaxQuestion('Quanto vou ter de restituição?')).toBe(true);
    expect(isTaxQuestion('vou pagar imposto de renda este ano?')).toBe(true);
    expect(isTaxQuestion('como fica minha declaração do IR')).toBe(true);
    expect(isTaxQuestion('quanto tenho de saldo?')).toBe(false);
    expect(isTaxQuestion('quanto gastei este mês')).toBe(false);
  });

  it('a resposta usa os números do motor e avisa que não é conta da IA', () => {
    const snap = snapshotFromResult(result);
    expect(snap).not.toBeNull();
    const text = buildTaxChatAnswer(snap);
    expect(text).toContain('Imposto devido no ano');
    expect(text).toContain('motor de regras');
    expect(text).toContain('não substitui');
    const refundOrDue = result.projectedRefundCents > 0 ? 'Restituição prevista' : 'Imposto a pagar previsto';
    expect(text).toContain(refundOrDue);
  });

  it('sem simulação, orienta a abrir a aba Imposto de Renda', () => {
    expect(buildTaxChatAnswer(null)).toContain('Remuneração → Imposto de Renda');
  });

  it('a última simulação fica presa ao titular', () => {
    rememberTaxSimulation('uid-a', snapshotFromResult(result));
    expect(lastTaxSimulation('uid-a')).not.toBeNull();
    expect(lastTaxSimulation('uid-b')).toBeNull();
    rememberTaxSimulation('uid-b', null);
    expect(lastTaxSimulation('uid-a')).not.toBeNull();
    rememberTaxSimulation('uid-a', null);
    expect(lastTaxSimulation('uid-a')).toBeNull();
  });
});
