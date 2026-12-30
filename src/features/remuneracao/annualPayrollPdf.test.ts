import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { annualPayrollPdf } from './annualPayrollPdf';
import type { AnnualPayroll } from './parseRhnetAnnual';

const fixtures = (length: number): AnnualPayroll => ({
  year: '2031', months: [], totals: { gross: 0 as Centavos, discounts: 0 as Centavos, net: 0 as Centavos },
  rubrics: Array.from({ length }, (_, i) => {
    const cents = (i === 1 ? 0 : 12345) as Centavos;
    return { code: String(900000 + i), description: 'Descrição de teste omitida', nature: i % 2 ? 'Desconto' : 'Provento', months: [null, cents], total: cents };
  }),
});
const all = { month: null, nature: 'all', search: '' } as const;

describe('PDF local do relatório', () => {
  it('gera duas páginas com índices em bytes e sem campos cadastrais', () => {
    const bytes = annualPayrollPdf(fixtures(33), all)!;
    const doc = new TextDecoder().decode(bytes);
    expect(doc.length).toBe(bytes.length);
    expect(doc).toContain('/Count 2 /Kids [5 0 R 7 0 R]');
    expect(doc).toContain('(900032)');
    expect(doc).not.toContain('de teste omitida');
    const start = Number(/startxref\n(\d+)/.exec(doc)?.[1]);
    expect(doc.slice(start, start + 4)).toBe('xref');
    const pointers = doc.slice(start).split('\n').slice(3, 11);
    for (const [i, pointer] of pointers.entries()) {
      const offset = Number(pointer.split(' ')[0]);
      expect(doc.slice(offset)).toMatch(new RegExp(`^${i + 1} 0 obj`));
    }
    for (const stream of doc.matchAll(/\/Length (\d+) >>\nstream\n([\s\S]*?)endstream/g)) {
      expect(stream[2]?.length).toBe(Number(stream[1]));
    }
  });
  it('preserva zero explícito, mas não cria PDF para recorte vazio ou data inválida', () => {
    const one = { month: 1, nature: 'Desconto', search: '900001' } as const;
    const doc = new TextDecoder().decode(annualPayrollPdf(fixtures(2), one)!);
    expect(doc).toContain('(900001)');
    expect(doc).toContain('(R$ 0,00)');
    expect(doc).not.toContain('(900000)');
    expect(annualPayrollPdf(fixtures(2), { ...one, month: 0 })).toBeNull();
    expect(annualPayrollPdf(fixtures(2), { ...one, month: -1 })).toBeNull();
  });
  it('mostra o tipo de provento escolhido e os subtotais por tipo', () => {
    const doc = new TextDecoder().decode(annualPayrollPdf(fixtures(3), all, { 0: 'decimo', 2: 'extra' })!);
    expect(doc).toContain('(Tipo de provento)');
    expect(doc).toContain('(13\\272 sal\\341rio)');
    expect(doc).toContain('(Rendimentos vari\\341veis)');
    expect(doc).toContain('(13\\272 sal\\341rio no recorte)');
    const discountsOnly = new TextDecoder().decode(annualPayrollPdf(fixtures(3), { ...all, nature: 'Desconto' }, { 0: 'decimo' })!);
    expect(discountsOnly).not.toContain('(13\\272 sal\\341rio no recorte)');
  });
});
