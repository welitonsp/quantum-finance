import { describe, it, expect } from 'vitest';
import { checkReceipt, suggestPeople, type PaymentRow } from './receiptCheck';
import { familyReview } from './familyReview';
import { toCentavos } from '../../../shared/types/money';

const row: PaymentRow = familyReview([{ id: 'a', description: 'Consulta médica', category: 'Saúde',
  date: '2026-03-15', type: 'saida', value_cents: toCentavos('1.200,00') }], 'u', 2026)[0]!;
const receipt = 'Paciente: Ana Exemplo CPF 000.000.000-00 Data do pagamento: 15/03/2026 Valor pago: R$ 1.200,00';

describe('Campos explícitos dos recibos', () => {
  it('lê pagamento médico sem devolver CPF ou texto integral', () => {
    expect(checkReceipt(receipt, row)).toEqual({ name: 'ANA EXEMPLO', amount: 120000, date: row.date, issues: [] });
  });
  it('lê mensalidade escolar', () => {
    expect(checkReceipt('Aluna: Ána Exemplo Matrícula 3 Pago em 15/03/2026 Total pago 1200,00', { ...row, kind: 'education' }).issues).toEqual([]);
  });
  it('não usa vencimento, pagador e valor devido', () => {
    expect(checkReceipt('Pagador: Ana Exemplo Vencimento 15/03/2026 Valor devido 1200,00', row)).toMatchObject({ name: null, amount: null, date: null });
  });
  it('destaca diferença de um centavo e dia incorreto', () => {
    expect(checkReceipt(receipt.replace('15/03', '16/03').replace(',00', ',01'), row).issues).toHaveLength(2);
  });
  it.each([' Paciente: Ana Outra', ' Valor pago 200,00', ' Pago em 20/04/2026', ' Reembolso', ' Cancelado',
    ' Estornos', ' Devoluções', ' Cancelamentos', ' Canceladas'])('revisa campo adicional %s', extra => {
    expect(checkReceipt(receipt + extra, row).issues.length).toBeGreaterThan(0);
  });
  it('não reaproveita beneficiário entre homônimos já atribuídos a pessoas distintas', () => {
    const check = checkReceipt(receipt, row);
    const checks = new Map([['a', check], ['b', check], ['c', check], ['d', { ...check, issues: ['rever'] }]]);
    const people = ['Titular', 'Dependente 1'];
    const manual = new Map([['a', 'Titular'], ['b', 'Dependente 1']]);
    expect(suggestPeople(checks, manual, people).size).toBe(0);
    manual.set('b', 'Já consta na folha ou no ajuste');
    expect([...suggestPeople(checks, manual, people)]).toEqual([['c', 'Titular']]);
  });
});

it.each(['material escolar', 'materiais escolares', 'transportes escolares', 'uniformes', 'cursos de idiomas',
  'cursos de inglês', 'curso de idioma', 'aulas particulares'])('sinaliza %s na mesma cobrança do ensino', item => {
  const check = checkReceipt(receipt.replace('Paciente', 'Aluno') + ' Ensino fundamental e ' + item, { ...row, kind: 'education' });
  expect(check.screening).toContain('Separe material');
  expect(check.needsItemization).toBe(true);
  expect(check.issues.length).toBeGreaterThan(0);
});
it.each(['medicamentos', 'farmácias', 'reembolsos'])('mantém conta médica com %s para conferência', item => {
  const check = checkReceipt(receipt + ' Consulta médica e ' + item, row);
  expect(check.screening).toContain('hospitalar');
  expect(check.needsItemization).toBe(true);
});

it.each([
  { description: 'Consulta médica sem discriminação dos itens', kind: 'health' as const },
  { description: 'Ensino fundamental com despesas não detalhadas', kind: 'education' as const },
  { description: 'Consulta médica sem detalhamento.', kind: 'health' as const },
])('prioriza o aviso de falta de detalhamento em $description', ({ description, kind }) => {
  const text = kind === 'education' ? receipt.replace('Paciente', 'Aluno') : receipt;
  const check = checkReceipt(text + ' ' + description, { ...row, kind });
  expect(check.needsItemization).toBe(true);
  expect(check.issues.length).toBeGreaterThan(0);
});
