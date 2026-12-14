import { describe, it, expect } from 'vitest';
import { projectCardInvoices, invoiceCompetenciaForDate, closedInvoiceDueDate, hasUnconfirmedCurrentInvoiceTotal } from './cardProjection';
import type { Centavos } from '../shared/types/money';
import type { CreditCardWithMetrics, Transaction } from '../shared/types/transaction';

const cents = (v: number) => v as Centavos;

interface ChargeSpec {
  id: string;
  date: string;
  value_cents: number;
  cardId?: string;
  isDeleted?: boolean;
  installmentGroupId?: string;
  installmentIndex?: number;
  installmentCount?: number;
}

function charge(spec: ChargeSpec): Transaction {
  const { value_cents, ...rest } = spec;
  return {
    cardId: 'card-1',
    type:   'saida',
    category: 'Outros',
    source: 'manual',
    ...rest,
    value_cents: cents(value_cents),
  } as Transaction;
}

// ─── invoiceCompetenciaForDate ────────────────────────────────────────────────
describe('invoiceCompetenciaForDate', () => {
  it('fechamento 31 em fevereiro fecha no último dia do mês', () => {
    expect(invoiceCompetenciaForDate('2027-02-27', 31)).toBe('2027-01');
    expect(invoiceCompetenciaForDate('2027-02-28', 31)).toBe('2027-02');
    expect(invoiceCompetenciaForDate('2027-03-01', 31)).toBe('2027-02');
    expect(invoiceCompetenciaForDate('2027-03-30', 31)).toBe('2027-02');
    expect(invoiceCompetenciaForDate('2027-03-31', 31)).toBe('2027-03');
  });

  it('fechamento 30 em fevereiro de ano bissexto fecha no dia 29', () => {
    expect(invoiceCompetenciaForDate('2028-02-28', 30)).toBe('2028-01');
    expect(invoiceCompetenciaForDate('2028-02-29', 30)).toBe('2028-02');
  });

  it('fechamento 31 em mês de 30 dias fecha no dia 30', () => {
    expect(invoiceCompetenciaForDate('2027-04-29', 31)).toBe('2027-03');
    expect(invoiceCompetenciaForDate('2027-04-30', 31)).toBe('2027-04');
  });

  it('dia < closingDay → janela aberta no mês anterior', () => {
    expect(invoiceCompetenciaForDate('2025-03-05', 10)).toBe('2025-02');
  });

  it('dia == closingDay → janela do mês corrente (fechamento ainda integra)', () => {
    expect(invoiceCompetenciaForDate('2025-03-10', 10)).toBe('2025-03');
  });

  it('dia > closingDay → janela do mês corrente', () => {
    expect(invoiceCompetenciaForDate('2025-03-15', 10)).toBe('2025-03');
  });

  it('virada de ano: janeiro antes do fechamento → dezembro anterior', () => {
    expect(invoiceCompetenciaForDate('2025-01-05', 10)).toBe('2024-12');
  });

  it('data incompleta usa fallback de mês/dia (dia=1 → janela anterior)', () => {
    // '2025' → y=2025, m e d ausentes → m=1, d=1; d(1) < closingDay(10) → dez/2024
    expect(invoiceCompetenciaForDate('2025', 10)).toBe('2024-12');
  });

  it('closingDay fora da faixa 1–31 não desloca a janela', () => {
    // closingDay=0 → condição de ajuste falsa → mês corrente sem deslocamento
    expect(invoiceCompetenciaForDate('2025-03-05', 0)).toBe('2025-03');
  });
});

// ─── projectCardInvoices — R$ 100,00 em 3x ────────────────────────────────────
describe('projectCardInvoices — compra R$ 100,00 em 3x', () => {
  // 10000 centavos / 3 → 3333, 3333, 3334 (resto na última), como o installmentRepo.
  const installments: Transaction[] = [
    charge({ id: 'i1', date: '2025-03-15', value_cents: 3333, installmentGroupId: 'g', installmentIndex: 1, installmentCount: 3 }),
    charge({ id: 'i2', date: '2025-04-15', value_cents: 3333, installmentGroupId: 'g', installmentIndex: 2, installmentCount: 3 }),
    charge({ id: 'i3', date: '2025-05-15', value_cents: 3334, installmentGroupId: 'g', installmentIndex: 3, installmentCount: 3 }),
  ];

  it('distribui parcelas em fatura atual + 2 futuras e calcula limite efetivo', () => {
    const result = projectCardInvoices({
      cardId:          'card-1',
      closingDay:      10,
      limitCents:      cents(500000), // R$ 5.000
      transactions:    installments,
      referenceDateISO:'2025-03-20',
    });

    expect(result.currentCompetencia).toBe('2025-03');
    expect(result.currentInvoiceCents).toBe(3333);

    expect(result.futureInvoices).toHaveLength(2);
    expect(result.futureInvoices.map(f => f.competencia)).toEqual(['2025-04', '2025-05']);
    expect(result.futureInvoices.map(f => f.netCents)).toEqual([3333, 3334]);

    expect(result.committedFutureCents).toBe(6667);
    expect(result.openTotalCents).toBe(10000);
    // Limite efetivo desconta TODAS as parcelas, não só a fatura atual.
    expect(result.effectiveAvailableCents).toBe(490000);
  });

  it('nenhum centavo se perde na soma das faturas', () => {
    const result = projectCardInvoices({
      cardId: 'card-1', closingDay: 10, limitCents: cents(500000),
      transactions: installments, referenceDateISO: '2025-03-20',
    });
    const soma = result.currentInvoiceCents + result.committedFutureCents;
    expect(soma).toBe(10000);
  });
});

// ─── projectCardInvoices — compra próxima ao fechamento ───────────────────────
describe('projectCardInvoices — compra próxima ao fechamento', () => {
  it('compra após o fechamento cai na fatura seguinte, não na atual', () => {
    // Hoje 05/03 (antes do fechamento 10) → fatura atual = 2025-02.
    // Compra 15/03 (após fechamento) → fatura 2025-03 (futura).
    const result = projectCardInvoices({
      cardId: 'card-1', closingDay: 10, limitCents: cents(500000),
      transactions: [charge({ id: 'c1', date: '2025-03-15', value_cents: 20000 })],
      referenceDateISO: '2025-03-05',
    });

    expect(result.currentCompetencia).toBe('2025-02');
    expect(result.currentInvoiceCents).toBe(0);
    expect(result.futureInvoices).toEqual([
      expect.objectContaining({ competencia: '2025-03', netCents: 20000 }),
    ]);
    expect(result.committedFutureCents).toBe(20000);
  });

  it('compra no dia exato do fechamento integra a fatura corrente daquele mês', () => {
    const result = projectCardInvoices({
      cardId: 'card-1', closingDay: 10, limitCents: cents(500000),
      transactions: [charge({ id: 'c1', date: '2025-03-10', value_cents: 20000 })],
      referenceDateISO: '2025-03-25',
    });
    expect(result.currentCompetencia).toBe('2025-03');
    expect(result.currentInvoiceCents).toBe(20000);
    expect(result.futureInvoices).toHaveLength(0);
  });
});

// ─── projectCardInvoices — pagamentos e cancelamentos ─────────────────────────
describe('projectCardInvoices — abatimentos', () => {
  it('pagamento de fatura futura reduz o comprometimento daquele mês', () => {
    const txs: Transaction[] = [
      charge({ id: 'i1', date: '2025-03-15', value_cents: 10000 }),
      charge({ id: 'i2', date: '2025-04-15', value_cents: 10000 }),
      // pagamento atribuído à competência futura 2025-04
      { id: 'pay', cardId: 'card-1', type: 'saida', value_cents: cents(4000), date: '2025-03-21', paidInvoiceMonth: '2025-04', source: 'manual', category: 'Outros' } as Transaction,
    ];
    const result = projectCardInvoices({
      cardId: 'card-1', closingDay: 10, limitCents: cents(500000),
      transactions: txs, referenceDateISO: '2025-03-20',
    });
    expect(result.currentInvoiceCents).toBe(10000);
    expect(result.futureInvoices).toEqual([
      expect.objectContaining({ competencia: '2025-04', chargesCents: 10000, paymentsCents: 4000, netCents: 6000 }),
    ]);
    expect(result.committedFutureCents).toBe(6000);
  });

  it('parcela futura cancelada (soft-delete) não compromete o limite', () => {
    const txs: Transaction[] = [
      charge({ id: 'i1', date: '2025-03-15', value_cents: 10000 }),
      charge({ id: 'i2', date: '2025-04-15', value_cents: 10000, isDeleted: true }),
    ];
    const result = projectCardInvoices({
      cardId: 'card-1', closingDay: 10, limitCents: cents(500000),
      transactions: txs, referenceDateISO: '2025-03-20',
    });
    expect(result.committedFutureCents).toBe(0);
    expect(result.futureInvoices).toHaveLength(0);
    expect(result.effectiveAvailableCents).toBe(490000);
  });

  it('limite efetivo nunca fica negativo (compra acima do limite)', () => {
    const txs: Transaction[] = [
      charge({ id: 'i1', date: '2025-03-15', value_cents: 60000 }),
      charge({ id: 'i2', date: '2025-04-15', value_cents: 60000 }),
    ];
    const result = projectCardInvoices({
      cardId: 'card-1', closingDay: 10, limitCents: cents(100000),
      transactions: txs, referenceDateISO: '2025-03-20',
    });
    expect(result.openTotalCents).toBe(120000);
    expect(result.effectiveAvailableCents).toBe(0);
  });

  it('usa createdAt quando a transação não tem date', () => {
    const txs: Transaction[] = [
      { id: 'c1', cardId: 'card-1', type: 'saida', value_cents: cents(15000), createdAt: '2025-03-15T09:00:00Z', source: 'manual', category: 'Outros' } as Transaction,
    ];
    const result = projectCardInvoices({
      cardId: 'card-1', closingDay: 10, limitCents: cents(500000),
      transactions: txs, referenceDateISO: '2025-03-25',
    });
    // createdAt 15/03 (> fechamento 10) → fatura corrente 2025-03
    expect(result.currentInvoiceCents).toBe(15000);
  });

  it('ignora despesa sem date e sem createdAt', () => {
    const txs: Transaction[] = [
      charge({ id: 'i1', date: '2025-03-15', value_cents: 10000 }),
      { id: 'nodate', cardId: 'card-1', type: 'saida', value_cents: cents(99999), source: 'manual', category: 'Outros' } as Transaction,
    ];
    const result = projectCardInvoices({
      cardId: 'card-1', closingDay: 10, limitCents: cents(500000),
      transactions: txs, referenceDateISO: '2025-03-20',
    });
    // a tx sem data é descartada → só a de 10000 conta
    expect(result.openTotalCents).toBe(10000);
  });

  it('ignora transações de outros cartões', () => {
    const txs: Transaction[] = [
      charge({ id: 'i1', date: '2025-03-15', value_cents: 10000 }),
      charge({ id: 'other', cardId: 'card-2', date: '2025-03-15', value_cents: 99999 }),
    ];
    const result = projectCardInvoices({
      cardId: 'card-1', closingDay: 10, limitCents: cents(500000),
      transactions: txs, referenceDateISO: '2025-03-20',
    });
    expect(result.openTotalCents).toBe(10000);
  });
});

// ─── Fatura fechada a pagar (entre o fechamento e o vencimento) ──────────────
describe('fatura fechada a pagar', () => {
  // Fecha dia 5, vence dia 15. Compras de 06/11 a 04/12 formam a fatura que
  // fecha em 05/12 e vence em 15/12 (competência 2026-11, mês de início).
  const base = {
    cardId: 'card-1',
    closingDay: 5,
    dueDay: 15,
    limitCents: cents(500_000),
  };
  const novembro = charge({ id: 'nov', date: '2026-11-20', value_cents: 300_000 });
  const dezembro = charge({ id: 'dez', date: '2026-12-07', value_cents: 5_000 });

  it('vencimento: mesmo mês quando vence depois do fechamento, mês seguinte quando antes', () => {
    expect(closedInvoiceDueDate('2026-12', 5, 15)).toBe('2026-12-15');
    expect(closedInvoiceDueDate('2026-12', 25, 5)).toBe('2027-01-05');
    expect(closedInvoiceDueDate('2027-01', 25, 31)).toBe('2027-01-31');
    expect(closedInvoiceDueDate('2027-01', 20, 30)).toBe('2027-01-30');
    expect(closedInvoiceDueDate('2027-01', 31, 30)).toBe('2027-02-28');
  });

  it('antes do vencimento a fatura fechada aparece e ocupa o limite', () => {
    const p = projectCardInvoices({ ...base, transactions: [novembro, dezembro], referenceDateISO: '2026-12-10' });
    expect(p.currentCompetencia).toBe('2026-12');
    expect(p.currentInvoiceCents).toBe(5_000);
    expect(p.closedCompetencia).toBe('2026-11');
    expect(p.closedInvoiceCents).toBe(300_000);
    expect(p.closedDueDateISO).toBe('2026-12-15');
    expect(p.openTotalCents).toBe(305_000);
    expect(p.effectiveAvailableCents).toBe(195_000);
  });

  it('no dia do vencimento ainda conta; no dia seguinte não', () => {
    const noDia = projectCardInvoices({ ...base, transactions: [novembro], referenceDateISO: '2026-12-15' });
    expect(noDia.closedInvoiceCents).toBe(300_000);
    const depois = projectCardInvoices({ ...base, transactions: [novembro], referenceDateISO: '2026-12-16' });
    expect(depois.closedInvoiceCents).toBe(0);
    expect(depois.effectiveAvailableCents).toBe(500_000);
  });

  it('sem dueDay mantém o comportamento anterior', () => {
    const { dueDay: _ignorado, ...semVencimento } = base;
    const p = projectCardInvoices({ ...semVencimento, transactions: [novembro, dezembro], referenceDateISO: '2026-12-10' });
    expect(p.closedInvoiceCents).toBe(0);
    expect(p.closedDueDateISO).toBeNull();
    expect(p.openTotalCents).toBe(5_000);
  });

  it('pagamento feito antes do vencimento quita a fatura fechada, não a aberta', () => {
    const pagamento = { ...charge({ id: 'pag', date: '2026-12-10', value_cents: 300_000 }), paidInvoiceMonth: '2026-11' } as Transaction;
    const depoisDeCompra = charge({ id: 'dez2', date: '2026-12-20', value_cents: 200_000 });
    const p = projectCardInvoices({ ...base, transactions: [novembro, dezembro, pagamento, depoisDeCompra], referenceDateISO: '2026-12-21' });
    expect(p.closedInvoiceCents).toBe(0);
    // as compras de dezembro continuam na fatura aberta
    expect(p.currentInvoiceCents).toBe(205_000);
    expect(p.effectiveAvailableCents).toBe(295_000);
  });

  it('no corte por data, só abate um pagamento datado quando chega o dia do lançamento', () => {
    const payment = {
      ...charge({ id: 'p', date: '2026-12-13', value_cents: 300_000 }),
      paidInvoiceMonth: '2026-11',
    };
    const input = {
      ...base, transactions: [novembro, payment], paymentCutoff: 'reference-date' as const,
    };
    const before = projectCardInvoices({ ...input, referenceDateISO: '2026-12-12' });
    const onDate = projectCardInvoices({ ...input, referenceDateISO: '2026-12-13' });
    expect(before.closedInvoiceCents).toBe(300_000);
    expect(before.effectiveAvailableCents).toBe(200_000);
    expect(onDate.closedInvoiceCents).toBe(0);
  });

  it.each(['', '2026-11-31', '2026-12-01T12:00:00Z'])(
    'no corte por data, não abate lançamento com data civil inválida (%s)',
    (date) => {
      const payment = { ...charge({ id: 'p', date, value_cents: 300_000 }), paidInvoiceMonth: '2026-11' };
      const p = projectCardInvoices({
        ...base, transactions: [novembro, payment], referenceDateISO: '2026-12-12',
        paymentCutoff: 'reference-date',
      });
      expect(p.closedInvoiceCents).toBe(300_000);
    },
  );

  it('no corte por data, preserva parcela futura sem abater pagamento posterior à referência', () => {
    const p = projectCardInvoices({
      ...base, referenceDateISO: '2026-12-12', paymentCutoff: 'reference-date',
      transactions: [
        charge({ id: 'f', date: '2027-01-12', value_cents: 250_001 }),
        { ...charge({ id: 'p', date: '2027-01-10', value_cents: 99_999 }), paidInvoiceMonth: '2027-01' },
      ],
    });
    expect(p.futureInvoices).toMatchObject([{ competencia: '2027-01', paymentsCents: 0, netCents: 250_001 }]);
  });

  it('pagamento parcial deixa o restante da fatura fechada', () => {
    const parcial = { ...charge({ id: 'pag', date: '2026-12-10', value_cents: 100_000 }), paidInvoiceMonth: '2026-11' } as Transaction;
    const p = projectCardInvoices({ ...base, transactions: [novembro, parcial], referenceDateISO: '2026-12-12' });
    expect(p.closedInvoiceCents).toBe(200_000);
  });

  it('lista fatura passada com resíduo local, sem somá-la à fatura atual ou ao limite', () => {
    const referenceDateISO = '2026-12-20';
    const partial = {
      ...charge({ id: 'pag', date: '2026-12-18', value_cents: 100_000 }),
      paidInvoiceMonth: '2026-11',
    };
    const future = charge({ id: 'fut', date: '2027-01-06', value_cents: 5000 });
    const result = projectCardInvoices({ ...base, transactions: [novembro, dezembro, partial, future], referenceDateISO });
    expect(result.invoicePaymentOptions).toEqual([
      { competencia: '2026-12', netCents: 5_000, closingDateISO: '2027-01-05', dueDateISO: '2027-01-15', status: 'open' },
      { competencia: '2026-11', netCents: 200_000, closingDateISO: '2026-12-05', dueDateISO: '2026-12-15', status: 'past-due-date' },
    ]);
    expect(result.closedInvoiceCents).toBe(0);
    expect(result.openTotalCents).toBe(10_000);
    expect(result.effectiveAvailableCents).toBe(490_000);
  });

  it('um pagamento tardio vinculado à fatura antiga não abate a fatura atual', () => {
    const paid = { ...charge({ id: 'pag', date: '2026-12-18', value_cents: 300_000 }), paidInvoiceMonth: '2026-11' };
    const result = projectCardInvoices({ ...base, transactions: [novembro, dezembro, paid], referenceDateISO: '2026-12-20' });
    expect(result.currentInvoiceCents).toBe(5_000);
    expect(result.invoicePaymentOptions.map(option => option.competencia)).toEqual(['2026-12']);
  });

  it('fecha 25 e vence 5: no dia 3 do mês seguinte a fatura fechada ainda está a pagar', () => {
    const p = projectCardInvoices({
      ...base, closingDay: 25, dueDay: 5,
      transactions: [charge({ id: 'a', date: '2026-12-10', value_cents: 80_000 })],
      referenceDateISO: '2027-01-03',
    });
    expect(p.currentCompetencia).toBe('2026-12');
    expect(p.closedCompetencia).toBe('2026-11');
    expect(p.closedDueDateISO).toBe('2027-01-05');
    // a compra de 10/12 é da janela 25/11–24/12 → fatura fechada
    expect(p.closedInvoiceCents).toBe(80_000);
  });
});

describe('hasUnconfirmedCurrentInvoiceTotal', () => {
  it.each([
    ['aberta', '2026-12-10', '2026-11', '2026-12-14', 15000, false, 'card-1', true],
    ['quitação integral', '2026-12-10', '2026-11', '2026-12-14', 22000, false, 'card-1', true],
    ['outra competência', '2026-12-10', '2026-10', '2026-12-14', 15000, false, 'card-1', false],
    ['parcela futura', '2026-12-21', '2026-12', '2026-12-14', 15000, false, 'card-1', false],
    ['fatura antiga já vencida', '2026-10-10', '2026-09', '2026-12-14', 15000, false, 'card-1', false],
    ['pagamento excluído', '2026-12-10', '2026-11', '2026-12-14', 15000, true, 'card-1', false],
    ['outro cartão', '2026-12-10', '2026-11', '2026-12-14', 15000, false, 'desconhecido', false],
    ['pagamento de hoje', '2026-12-10', '2026-11', '2026-12-13', 15000, false, 'card-1', false],
  ] as const)('confere impacto no passivo atual: %s', (_label, chargeDate, competence, date, amount, isDeleted, paymentCardId, expected) => {
    const card = { id: 'card-1', closingDay: 20, dueDay: 27 } as CreditCardWithMetrics;
    const txs = [
      charge({ id: 'charge', date: chargeDate, value_cents: 22000 }),
      { ...charge({ id: 'payment', date, value_cents: amount, isDeleted, cardId: paymentCardId }), paidInvoiceMonth: competence },
    ];
    const projection = projectCardInvoices({
      cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay,
      limitCents: cents(100000), transactions: txs, referenceDateISO: '2026-12-13',
    });
    card.metrics = { limitCents: cents(100000), faturaCents: projection.currentInvoiceCents,
      closedInvoiceCents: projection.closedInvoiceCents } as CreditCardWithMetrics['metrics'];
    expect(hasUnconfirmedCurrentInvoiceTotal([card], txs, '2026-12-13')).toBe(expected);
  });
});
