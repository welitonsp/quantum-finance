// P15 · R13: perguntas sobre contracheque respondidas no aparelho. Dados fictícios.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';

const h = vi.hoisted(() => ({ index: vi.fn(), months: vi.fn() }));
vi.mock('./savedPayroll', () => ({ loadMonthIndex: h.index, loadSavedMonths: h.months }));
import { askedMonth, isPayrollQuestion, payrollChatAnswer } from './payrollChat';

const c = (n: number) => n as Centavos;
const row = (reference: string, net: number, source = 'A') => ({
  id: source + reference, source, label: 'Fonte ' + source, reference, revision: 1, gross: c(net + 10_000), discounts: c(10_000), net: c(net),
});
const sheet = (r: ReturnType<typeof row>) => ({ reference: r.reference, gross: r.gross, discounts: r.discounts, net: r.net, items: [
  { code: '1', description: 'VENCIMENTO', quantity: null, cents: r.gross, nature: 'Provento' as const },
  { code: '9', description: 'PREVIDENCIA', quantity: null, cents: r.discounts, nature: 'Desconto' as const },
] });
const index = [row('2030-12', 420_000), row('2030-11', 400_000), row('2030-03', 390_000), row('2029-03', 350_000)];

beforeEach(() => {
  h.index.mockReset().mockResolvedValue(index);
  h.months.mockReset().mockImplementation(async (_uid: string, rows: ReturnType<typeof row>[]) => rows.map(sheet));
});

it.each([
  ['Por que meu salário caiu?', true], ['Quanto foi meu último contracheque?', true], ['O líquido mudou em março?', true],
  ['quais descontos do holerite', true], ['Quanto gastei com mercado?', false], ['Quanto recebi este mês?', false], ['liquidação de loja', false],
])('reconhece a pergunta "%s": %s', (text, expected) => expect(isPayrollQuestion(text)).toBe(expected));

it('entende o mês pedido', () => {
  expect(askedMonth('contracheque de março', index)).toBe('2030-03');
  expect(askedMonth('contracheque de março de 2029', index)).toBe('2029-03');
  expect(askedMonth('holerite 3/2029', index)).toBe('2029-03');
  expect(askedMonth('meu contracheque', index)).toBeNull();
});

describe('resposta', () => {
  it('mostra a última folha e o que mudou desde a anterior', async () => {
    const text = await payrollChatAnswer('u', 'por que meu salário mudou?');
    expect(text).toMatch(/Fonte A, 12\/2030\*\*: bruto R\$\s4\.300,00, descontos R\$\s100,00, líquido R\$\s4\.200,00/);
    expect(text).toMatch(/Em relação a 11\/2030, o líquido subiu R\$\s200,00.*VENCIMENTO/);
    expect(text).toContain('Nada foi enviado à IA');
  });
  it('não inventa valor sem folha, sem o mês ou com falha', async () => {
    expect(await payrollChatAnswer('u', 'contracheque de julho')).toMatch(/Não há folha salva desse mês/);
    expect(await payrollChatAnswer('u', 'contracheque de julho de 2028')).toMatch(/Não há folha salva de 07\/2028/);
    h.index.mockResolvedValueOnce([]);
    expect(await payrollChatAnswer('u', 'meu contracheque')).toMatch(/ainda não tem folha salva/);
    h.index.mockRejectedValueOnce(new Error('x'));
    const failed = await payrollChatAnswer('u', 'meu contracheque');
    expect(failed).toMatch(/Não consegui consultar/);
    expect(failed).not.toMatch(/R\$/);
  });
});
