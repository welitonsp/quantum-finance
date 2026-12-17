import { describe, it, expect } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import {
  competenceLabel, decideNetLaunch, matchWindow, payrollNetDescription, payrollNetIdempotencyKey, PAYROLL_NET_TAG,
  type PayrollNetRecord,
} from './payrollNetLaunch';

// Caso fictício do checklist P15 (R9): bruto 500.000, descontos 100.000 → líquido 400.000 centavos.
const record: PayrollNetRecord = {
  id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f', competence: '2026-11-01', label: 'Fonte fictícia', net: 400_000 as Centavos,
};
const tx = (over: Partial<Transaction>): Transaction => ({
  id: 't', description: 'PIX recebido', value_cents: 400_000 as Centavos, type: 'entrada', category: 'Outros', date: '2026-12-05', ...over,
} as Transaction);

describe('R9 · líquido da folha em Movimentações', () => {
  it('sem crédito igual na janela → oferecer o lançamento', () => {
    expect(decideNetLaunch(record, [tx({ value_cents: 399_999 as Centavos }), tx({ type: 'saida' })])).toEqual({ kind: 'none' });
  });

  it('um crédito igual vindo do extrato → pedir confirmação, nunca lançar sozinho', () => {
    const ofx = tx({ id: 'ofx-1', description: 'CREDITO SALARIO' });
    expect(decideNetLaunch(record, [ofx])).toEqual({ kind: 'existing', candidates: [ofx] });
  });

  it('vários créditos iguais → todos aparecem para a pessoa escolher', () => {
    const r = decideNetLaunch(record, [tx({ id: 'a' }), tx({ id: 'b' })]);
    expect(r.kind === 'existing' && r.candidates.map(c => c.id)).toEqual(['a', 'b']);
  });

  it('já lançado por aqui → não oferece de novo', () => {
    const own = tx({ id: 'own', description: payrollNetDescription(record), tags: [PAYROLL_NET_TAG] });
    expect(decideNetLaunch(record, [own])).toEqual({ kind: 'launched', transactionId: 'own' });
  });

  it('lançamento de outra competência com a mesma marca não bloqueia este mês', () => {
    const other = tx({ description: 'Líquido da folha 10/2026 · Fonte fictícia', tags: [PAYROLL_NET_TAG] });
    expect(decideNetLaunch(record, [other])).toEqual({ kind: 'none' });
  });

  it('retificação/complementar/13º: lançamento anterior da competência com outro valor é mostrado, não duplicado em silêncio', () => {
    const prev = tx({ id: 'rev1', description: payrollNetDescription(record), tags: [PAYROLL_NET_TAG], value_cents: 380_000 as Centavos });
    expect(decideNetLaunch(record, [prev])).toEqual({ kind: 'previous', previous: [prev] });
  });

  it('crédito apagado não conta', () => {
    expect(decideNetLaunch(record, [tx({ deletedAt: '2026-12-06T00:00:00Z' })])).toEqual({ kind: 'none' });
  });

  it('chave de idempotência estável por folha salva', () => {
    expect(payrollNetIdempotencyKey(record.id)).toBe(`payroll-net-${record.id}`);
    expect(payrollNetIdempotencyKey(record.id)).toBe(payrollNetIdempotencyKey(record.id.toUpperCase()));
    expect(() => payrollNetIdempotencyKey('x')).toThrow(RangeError);
  });

  it('janela de ±5 dias atravessa a virada do mês e do ano', () => {
    expect(matchWindow('2026-12-30')).toEqual({ start: '2026-12-25', end: '2027-01-04' });
    expect(matchWindow('2026-03-02')).toEqual({ start: '2026-02-25', end: '2026-03-07' });
  });

  it('descrição usa a competência, não a data do pagamento', () => {
    expect(competenceLabel('2026-11-01')).toBe('11/2026');
    expect(payrollNetDescription(record)).toBe('Líquido da folha 11/2026 · Fonte fictícia');
  });
});
