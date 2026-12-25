// Gestão do cartão: limite e datas. Dados fictícios.
import { describe, expect, it } from 'vitest';
import { cardLimitAndDates, changePct, daysBetween, limitLevel } from './cardInsights';

describe('changePct', () => {
  it('variação em % arredondada; sem base, nada', () => {
    expect(changePct(58000, 32000)).toBe(81);
    expect(changePct(10000, 20000)).toBe(-50);
    expect(changePct(100, null)).toBeNull();
    expect(changePct(100, 0)).toBeNull();
  });
});

describe('cardLimitAndDates', () => {
  const base = { limitCents: 1_000_000, openTotalCents: 250_000, closingDay: 29, dueDay: 10 };

  it('uso do limite com as faixas de cor', () => {
    expect(cardLimitAndDates(base, '2026-12-20')).toMatchObject({ usedPct: 25, level: 'baixo', availableCents: 750_000 });
    expect(limitLevel(33)).toBe('baixo');
    expect(limitLevel(34)).toBe('medio');
    expect(limitLevel(89)).toBe('medio');
    expect(limitLevel(90)).toBe('alto');
    expect(cardLimitAndDates({ ...base, openTotalCents: 1_200_000 }, '2026-12-20')).toMatchObject({ usedPct: 120, level: 'alto', availableCents: 0 });
  });

  it('próximo fechamento e vencimento da fatura atual', () => {
    const r = cardLimitAndDates(base, '2026-12-20');
    expect(r).toMatchObject({ closingDateISO: '2026-12-29', daysToClosing: 9, dueDateISO: '2027-01-10', daysToDue: 21 });
  });

  it('no dia do fechamento a fatura atual já é a seguinte', () => {
    const r = cardLimitAndDates(base, '2026-12-29');
    expect(r.closingDateISO).toBe('2027-01-29');
    expect(r.dueDateISO).toBe('2027-02-10');
  });

  it('fatura fechada ainda a pagar vence antes: é ela que aparece', () => {
    const r = cardLimitAndDates({ ...base, closedDueDateISO: '2027-01-10' }, '2027-01-02');
    expect(r.dueDateISO).toBe('2027-01-10');
    expect(r.daysToDue).toBe(8);
  });

  it('melhor dia de compra é o dia do fechamento, com o vencimento um mês adiante', () => {
    const r = cardLimitAndDates(base, '2026-12-20');
    expect(r.bestDay).toBe(29);
    expect(r.bestDayDueISO).toBe('2027-02-10');
  });

  it('fechamento 31 em fevereiro: melhor dia é o último dia do mês', () => {
    const r = cardLimitAndDates({ ...base, closingDay: 31 }, '2027-02-20');
    expect(r.closingDateISO).toBe('2027-02-28');
    expect(r.bestDay).toBe(28);
  });

  it('sem limite cadastrado não divide por zero', () => {
    expect(cardLimitAndDates({ ...base, limitCents: 0 }, '2026-12-20').usedPct).toBe(0);
  });
});

describe('daysBetween', () => {
  it('conta dias corridos atravessando o ano', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-12-20', '2026-12-20')).toBe(0);
  });
});
