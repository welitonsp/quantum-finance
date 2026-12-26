import { describe, expect, it } from 'vitest';
import { billDetail, billSituation, countLabel, groupBills, mapBill, sumBills } from './bills';
import type { Centavos } from '../../shared/types/money';

const raw = {
  kind: 'conta', ref_id: 't1', month: '2026-12', description: 'Condomínio', category: 'Moradia',
  amount_cents: 45_010, due_date: '2026-12-20', status: 'atrasada', paid_on: null, auto_post: false,
  frequency: 'mensal', account_id: null, can_undo: false, partial: false,
};
const bill = (over: Record<string, unknown> = {}) => mapBill({ ...raw, ...over });

describe('mapBill', () => {
  it('lê a linha do banco', () => {
    expect(bill()).toMatchObject({ key: 't1:2026-12', amountCents: 45_010, status: 'atrasada', autoPost: false });
  });

  it('formato inesperado é erro, nunca uma conta escondida', () => {
    for (const over of [{ amount_cents: 10.5 }, { amount_cents: '45010' }, { due_date: '20/12/2026' }, { status: 'outra' }, { ref_id: null }]) {
      expect(() => bill(over)).toThrow('bill_shape_invalid');
    }
    expect(() => mapBill(null)).toThrow('bill_shape_invalid');
  });
});

describe('situação em texto', () => {
  const today = '2026-12-23';
  it.each([
    [{ due_date: '2026-12-22' }, 'Atrasada há 1 dia'],
    [{ due_date: '2026-11-30' }, 'Atrasada há 23 dias'],
    [{ status: 'a_vencer', due_date: '2026-12-23' }, 'Vence hoje'],
    [{ status: 'a_vencer', due_date: '2026-12-24' }, 'Vence amanhã'],
    [{ status: 'a_vencer', due_date: '2027-01-02' }, 'Vence em 10 dias'],
    [{ status: 'paga', paid_on: '2026-12-21' }, 'Paga em 21/12'],
    [{ status: 'a_conferir', kind: 'cartao' }, 'Venceu em 20/12, sem pagamento registrado'],
  ])('%o', (over, expected) => {
    expect(billSituation(bill(over), today)).toBe(expected);
  });

  it('explica repetição, débito automático e fatura aberta', () => {
    expect(billDetail(bill())).toBe('Todo mês');
    expect(billDetail(bill({ kind: 'divida' }))).toBe('Parcela de Dívidas');
    expect(billDetail(bill({ frequency: 'unica' }))).toBe('Uma vez');
    expect(billDetail(bill({ auto_post: true }))).toBe('Todo mês · débito automático');
    expect(billDetail(bill({ kind: 'cartao', partial: true }))).toBe('Fatura aberta, valor até agora');
  });
});

it('separa por situação e soma em centavos', () => {
  const groups = groupBills([
    bill(), bill({ ref_id: 't2', amount_cents: 1 }),
    bill({ ref_id: 't3', status: 'paga', paid_on: '2026-12-01' }), bill({ ref_id: 't4', status: 'paga', paid_on: '2026-12-10' }),
  ]);
  expect(groups.late).toHaveLength(2);
  expect(groups.paid.map(b => b.refId)).toEqual(['t4', 't3']);
  expect(sumBills(groups.late)).toBe(45_011);
  expect(countLabel(1, 100 as Centavos)).toMatch(/^1 conta, R\$\s1,00$/);
});
