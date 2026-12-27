import { describe, it, expect } from 'vitest';
import Decimal from 'decimal.js';
import { computeMonthlyWithholding, computeAnnualAdjustment } from './taxEngine';
import { RULES_2025 } from './rules2025';
import { RULES_2026, rulesFor } from './rules2026';
import { sumPayers } from './payers';

// Vetores de docs/tax/TEST-VECTORS.md. Todos os valores são fictícios.

describe('IRRF mensal 2026 — exemplos oficiais da Receita', () => {
  it('M26-01: R$ 4.500,00 → imposto zero, redução limitada ao imposto da tabela', () => {
    const r = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 450_000, mode: 'simplified' });
    expect(r.calculationBaseCents).toBe(389_280);
    expect(r.tableTaxCents).toBe(20_039);
    expect(r.reductionCents).toBe(20_039);
    expect(r.taxCents).toBe(0);
    expect(r.status).toBe('complete');
  });

  it('M26-02: R$ 6.000,00 → R$ 394,54, redutor sobre o rendimento bruto', () => {
    const r = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 600_000, mode: 'simplified' });
    expect(r.calculationBaseCents).toBe(539_280);
    expect(r.tableTaxCents).toBe(57_429);
    expect(r.reductionCents).toBe(17_975);
    expect(r.taxCents).toBe(39_454);
    expect(r.warnings).toEqual([]);
  });

  // RFB, exemplos 2–5. O exemplo 3 também cobre M26-04 com a contribuição publicada.
  it.each([
    ['M26-07', 400_000, 37_341, 'simplified', 60_720, 339_280, 11_476, 11_476, 0],
    ['M26-10', 500_000, 50_960, 'simplified', 60_720, 439_280, 31_289, 31_289, 0],
    ['M26-08', 600_000, 64_960, 'legal', 64_960, 535_040, 56_263, 17_975, 38_288],
    ['M26-09', 760_720, 0, 'simplified', 60_720, 700_000, 101_627, 0, 101_627],
  ] as const)('%s — escolhe a dedução e confere cada etapa', (_id, taxableIncomeCents, officialPensionCents,
    deductionUsed, deductionsCents, calculationBaseCents, tableTaxCents, reductionCents, taxCents) => {
    expect(computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents, officialPensionCents }))
      .toMatchObject({ status: 'complete', deductionUsed, deductionsCents, calculationBaseCents,
        tableTaxCents, reductionCents, taxCents });
  });
});

describe('IRRF mensal 2026 — casos manuais', () => {
  it('M26-03: R$ 8.000,00 → sem redução', () => {
    const r = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 800_000, mode: 'simplified' });
    expect(r.reductionCents).toBe(0);
    expect(r.taxCents).toBe(112_429);
  });

  it('M26-04: melhor dedução escolhe o simplificado quando as legais são menores', () => {
    const r = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 500_000, officialPensionCents: 50_000 });
    expect(r.deductionUsed).toBe('simplified');
    expect(r.tableTaxCents).toBe(31_289);
    expect(r.warnings.some(w => w.startsWith('Redução'))).toBe(false);
    expect(r.taxCents).toBe(0);
  });

  it('melhor dedução escolhe as legais quando são maiores', () => {
    const r = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 800_000, officialPensionCents: 88_000, dependents: 1 });
    expect(r.deductionUsed).toBe('legal');
    expect(r.deductionsCents).toBe(88_000 + 18_959);
  });

  it('M26-05: abaixo da faixa isenta', () => {
    expect(computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 200_000 }).taxCents).toBe(0);
  });

  // HT02 · Vizinhos dos limites da Receita em 2026. O arredondamento atual segue em revisão (TAX-004).
  // https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026
  it.each([
    [499_999, 31_289, 31_289, 0, false],
    [500_001, 31_289, 31_289, 0, true],
    [734_999, 94_554, 1, 94_553, true],
    [735_001, 94_554, 0, 94_554, false],
  ] as const)('HT02 · redutor mensal com rendimento de %i centavos',
    (taxableIncomeCents, tableTaxCents, reductionCents, taxCents, rounded) => {
      const r = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents, mode: 'simplified' });
      expect(r).toMatchObject({ tableTaxCents, reductionCents, taxCents });
      expect(r.warnings.some(w => w.startsWith('Redução'))).toBe(rounded);
    });

  // HT02 / TAX-004: caracteriza a convenção atual, sem homologar o arredondamento.
  // https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026
  it('registra o único empate de meio centavo da redução mensal de 2026', () => {
    const r = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 700_000, mode: 'simplified' });
    // 978,62 − 0,133145 × 7.000 = 46,605. Imposto pela tabela de 849,29.
    expect(r.reductionCents).toBe(4_661);
    expect(r.taxCents).toBe(80_268);
    expect(r.calculationTrace.find(t => t.step.startsWith('Redução'))?.valueCents).toBe(4_661);
    expect(r.warnings.some(w => w.startsWith('Redução') && w.includes('meio para cima'))).toBe(true);
  });

  it('M26-06: fronteira de R$ 7.350,00 zera a redução e registra o arredondamento', () => {
    const r = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 735_000, mode: 'simplified' });
    expect(r.reductionCents).toBe(0);
    expect(r.taxCents).toBe(94_554);
    expect(r.warnings.some(w => w.startsWith('Redução') && w.includes('fração de centavo'))).toBe(true);
  });

  // HT02 · AC 2026. Limites da Receita ± 1 centavo. Valores antes da redução.
  // https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026
  // O arredondamento meio para cima caracteriza o motor atual (TAX-004 em aberto).
  // A alíquota distingue faixas mesmo quando o imposto arredondado coincide.
  it.each([
    ['mensal', 242879, '0%', 0],
    ['mensal', 242880, '0%', 0],
    ['mensal', 242881, '7,5%', 0],
    ['mensal', 282664, '7,5%', 2984],
    ['mensal', 282665, '7,5%', 2984],
    ['mensal', 282666, '15%', 2984],
    ['mensal', 375104, '15%', 16850],
    ['mensal', 375105, '15%', 16850],
    ['mensal', 375106, '22,5%', 16850],
    ['mensal', 466467, '22,5%', 37406],
    ['mensal', 466468, '22,5%', 37406],
    ['mensal', 466469, '27,5%', 37406],
    ['anual', 2914559, '0%', 0],
    ['anual', 2914560, '0%', 0],
    ['anual', 2914561, '7,5%', 0],
    ['anual', 3391979, '7,5%', 35806],
    ['anual', 3391980, '7,5%', 35807],
    ['anual', 3391981, '15%', 35806],
    ['anual', 4501259, '15%', 202198],
    ['anual', 4501260, '15%', 202198],
    ['anual', 4501261, '22,5%', 202199],
    ['anual', 5597615, '22,5%', 448878],
    ['anual', 5597616, '22,5%', 448879],
    ['anual', 5597617, '27,5%', 448879],
  ] as const)('HT02 %s · base %i centavos · faixa %s', (period, base, rate, tax) => {
    const annual = period === 'anual'
      ? computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: base, withholdingCents: 0 })
      : null;
    // TAX-004 · ambos os lados da mudança de faixa têm fração de centavo.
    if (annual && (base === 3_391_980 || base === 3_391_981)) {
      expect(annual.warnings.some(w => w.startsWith('Imposto pela tabela: fração de centavo'))).toBe(true);
    }
    const result = annual ? annual.complete
      : computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: base + 60_720, mode: 'simplified' });
    expect(result).toMatchObject({ calculationBaseCents: base, tableTaxCents: tax });
    const step = result?.calculationTrace.find(item => item.ruleId === `irpf.2026.${period}.tabela`);
    expect(step?.detail).toContain(`× ${rate} −`);
  });

  it('ano sem regra mensal fica bloqueado, sem valor calculado', () => {
    const r = computeMonthlyWithholding({ calendarYear: 2025, taxableIncomeCents: 600_000 });
    expect(r.status).toBe('blocked');
    expect(r.taxCents).toBe(0);
    expect(r.ruleVersion).toBeNull();
  });

  it('recusa valores não inteiros ou negativos', () => {
    expect(() => computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 100.5 })).toThrow(RangeError);
    expect(() => computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: -1 })).toThrow(RangeError);
    expect(() => computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 1, dependents: 1.5 })).toThrow(RangeError);
  });
});

describe('Ajuste anual 2026 — casos manuais', () => {
  it.each([
    [5_999_999, 269_415, 269_415, 0, false],
    [8_819_999, 849_934, 2, 849_932, true],
  ] as const)('HT02 · um centavo antes do limite anual com rendimento de %i centavos',
    (taxableIncomeCents, tableTaxCents, reductionCents, assessedTaxCents, rounded) => {
      const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents, withholdingCents: 0 });
      expect(r.simplified).toMatchObject({ tableTaxCents, reductionCents, assessedTaxCents });
      expect(r.warnings.some(w => w.startsWith('Redução'))).toBe(rounded);
    });

  it('A26-01: R$ 60.000,00 → imposto zero', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 6_000_000, withholdingCents: 0 });
    expect(r.simplified?.tableTaxCents).toBe(269_415);
    expect(r.best?.assessedTaxCents).toBe(0);
    expect(r.fiscalYear).toBe(2027);
  });

  it('A26-08: R$ 60.000,01 → entra na faixa parcial do redutor, limitado ao imposto da tabela', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 6_000_001, withholdingCents: 0 });
    // Simplificado: base 48.000,01; tabela 48.000,01 × 22,5% − 8.105,85 = 2.694,15.
    expect(r.simplified?.calculationBaseCents).toBe(4_800_001);
    expect(r.simplified?.tableTaxCents).toBe(269_415);
    // Redutor parcial: 8.429,73 − 0,095575 × 60.000,01 = 2.695,23, limitado a 2.694,15.
    expect(r.simplified?.reductionCents).toBe(269_415);
    expect(r.simplified?.assessedTaxCents).toBe(0);
    // Completa sem deduções: tabela 60.000,01 × 27,5% − 10.904,66 = 5.595,34; redutor 2.695,23.
    expect(r.complete?.tableTaxCents).toBe(559_534);
    expect(r.complete?.reductionCents).toBe(269_523);
    expect(r.complete?.assessedTaxCents).toBe(290_011);
    expect(r.best?.model).toBe('simplified');
  });

  it('HT02: confere a memória nos empates anuais antes da fronteira A26-09', () => {
    // Em 60.200 reais a redução é 2.676,115. A cada 400 reais cai 38,23.
    // Referência em centavos inteiros, independente da aritmética decimal do motor.
    for (let i = 0; i < 70; i++) {
      const taxableIncomeCents = 6_020_000 + i * 40_000;
      const expected = 267_612 - i * 3_823;
      const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents, withholdingCents: 0 });
      const context = String(taxableIncomeCents);
      for (const option of [r.complete, r.simplified]) {
        expect(option?.reductionCents, context).toBe(expected);
        expect(option?.calculationTrace.find(t => t.step.startsWith('Redução'))?.valueCents, context).toBe(expected);
      }
      expect(r.warnings.some(w => w.startsWith('Redução') && w.includes('meio para cima')), context).toBe(true);
    }
  });

  it('A26-09: R$ 88.200,00 → último valor da faixa parcial, redutor de fração de centavo', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 8_820_000, withholdingCents: 0 });
    // Simplificado no teto: base 70.560,00; tabela 70.560 × 27,5% − 10.904,66 = 8.499,34.
    expect(r.best?.model).toBe('simplified');
    expect(r.best?.tableTaxCents).toBe(849_934);
    // 8.429,73 − 0,095575 × 88.200,00 = 0,015 → 0,02 (meio para cima, com aviso).
    expect(r.best?.reductionCents).toBe(2);
    for (const option of [r.complete, r.simplified]) {
      expect(option?.calculationTrace.find(t => t.step.startsWith('Redução'))?.valueCents).toBe(2);
    }
    expect(r.best?.assessedTaxCents).toBe(849_932);
    expect(r.warnings.some(w => w.startsWith('Redução'))).toBe(true);
  });

  it('A26-10: R$ 88.200,01 → sem redutor', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 8_820_001, withholdingCents: 0 });
    expect(r.best?.tableTaxCents).toBe(849_934);
    expect(r.best?.reductionCents).toBe(0);
    expect(r.best?.assessedTaxCents).toBe(849_934);
  });

  it('A26-02: R$ 72.000,00 → R$ 3.387,01 com redução parcial', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 7_200_000, withholdingCents: 0 });
    expect(r.best?.model).toBe('simplified');
    expect(r.best?.tableTaxCents).toBe(493_534);
    expect(r.best?.reductionCents).toBe(154_833);
    expect(r.best?.assessedTaxCents).toBe(338_701);
    expect(r.projectedTaxDueCents).toBe(338_701);
  });

  it('A26-03: simplificado com teto de R$ 17.640,00 vence e sobra imposto a pagar', () => {
    const r = computeAnnualAdjustment({
      calendarYear: 2026, taxableIncomeCents: 10_000_000, withholdingCents: 900_000,
      officialPensionCents: 1_100_000, dependents: 1,
    });
    expect(r.simplified?.deductionsCents).toBe(1_764_000);
    expect(r.complete?.deductionsCents).toBe(1_327_508);
    expect(r.best?.model).toBe('simplified');
    expect(r.best?.assessedTaxCents).toBe(1_174_434);
    expect(r.projectedTaxDueCents).toBe(274_434);
    expect(r.projectedRefundCents).toBe(0);
  });

  it('A26-04: completa vence e gera restituição', () => {
    const r = computeAnnualAdjustment({
      calendarYear: 2026, taxableIncomeCents: 10_000_000, withholdingCents: 1_200_000,
      officialPensionCents: 1_400_000, dependents: 2,
    });
    expect(r.best?.model).toBe('complete');
    expect(r.best?.calculationBaseCents).toBe(8_144_984);
    expect(r.best?.assessedTaxCents).toBe(1_149_405);
    expect(r.projectedRefundCents).toBe(50_595);
    expect(r.warnings.join(' ')).toMatch(/fração de centavo/);
  });

  it('A26-05: 13º não entra na base nem no imposto compensável', () => {
    const sem = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 7_200_000, withholdingCents: 0 });
    const com = computeAnnualAdjustment({
      calendarYear: 2026, taxableIncomeCents: 7_200_000, withholdingCents: 0,
      exclusive: { decimoCents: 1_000_000, decimoWithholdingCents: 150_000 },
    });
    expect(com.best?.assessedTaxCents).toBe(sem.best?.assessedTaxCents);
    expect(com.projectedTaxDueCents).toBe(sem.projectedTaxDueCents);
    expect(com.exclusive.decimoWithholdingCents).toBe(150_000);
    expect(com.warnings.join(' ')).toMatch(/tributação exclusiva/);
  });

  it('A26-06: acima de R$ 600.000,00 fica bloqueado', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 70_000_000, withholdingCents: 0 });
    expect(r.status).toBe('blocked');
    expect(r.best).toBeNull();
  });

  it('A26-07: ano-calendário 2024 não suportado', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2024, taxableIncomeCents: 7_200_000, withholdingCents: 0 });
    expect(r.status).toBe('blocked');
    expect(r.fiscalYear).toBeNull();
  });

  it('instrução respeita o teto por pessoa', () => {
    const r = computeAnnualAdjustment({
      calendarYear: 2026, taxableIncomeCents: 10_000_000, withholdingCents: 0,
      dependents: 1, educationByPersonCents: [500_000, 100_000],
    });
    expect(r.complete?.deductionsCents).toBe(227_508 + 356_150 + 100_000);
  });

  it('previdência complementar sem contribuição ao regime oficial não é deduzida e deixa o resultado parcial', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 10_000_000, withholdingCents: 0, privatePensionCents: 500_000 });
    expect(r.status).toBe('partial');
    expect(r.complete?.deductionsCents).toBe(0);
    expect(r.missingData).toHaveLength(1);
  });

  it('previdência complementar é deduzida até 12% dos rendimentos tributáveis (Lei 9.532/1997, art. 11)', () => {
    const within = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 10_000_000, withholdingCents: 0, officialPensionCents: 1_000_000, contributesToOfficialPension: true, privatePensionCents: 500_000 });
    expect(within.status).toBe('complete');
    expect(within.complete?.deductionsCents).toBe(1_500_000);
    const above = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 10_000_000, withholdingCents: 0, contributesToOfficialPension: true, privatePensionCents: 2_000_000 });
    expect(above.complete?.deductionsCents).toBe(1_200_000);
    expect(above.warnings.some(w => w.includes('teto de 12%'))).toBe(true);
  });

  it('pagamentos antecipados entram no saldo', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 7_200_000, withholdingCents: 300_000, prepaymentsCents: 100_000 });
    expect(r.projectedRefundCents).toBe(61_299);
  });

  it('memória de cálculo cita a regra de cada passo', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 7_200_000, withholdingCents: 0 });
    const ids = r.best?.calculationTrace.map(t => t.ruleId).filter(Boolean);
    expect(ids).toEqual(['irpf.2026.anual.simplificado', 'irpf.2026.anual.tabela', 'irpf.2026.anual.reducao']);
    for (const ref of r.legalReferences) expect(ref.url).toMatch(/^https:\/\/www\.(planalto\.gov\.br|gov\.br)\//);
  });

  it('é determinístico e não altera a regra', () => {
    const input = { calendarYear: 2026, taxableIncomeCents: 9_876_543, withholdingCents: 1_234_567, healthCents: 345_678 };
    expect(computeAnnualAdjustment(input)).toEqual(computeAnnualAdjustment(input));
    expect(rulesFor(2026)).toBe(RULES_2026);
  });
});

describe('Regras 2026 — coerência com a lei', () => {
  it('tabela anual: limites = 12 × os mensais; parcela a deduzir contínua entre faixas', () => {
    // A Receita publica a parcela anual pela continuidade (ex.: 4.729,91), não 12 × 394,16 = 4.729,92.
    const annual = RULES_2026.annual.brackets;
    annual.forEach((b, i) => {
      const m = RULES_2026.monthly.brackets[i]!;
      expect(b.rate).toBe(m.rate);
      expect(b.upToCents).toBe(m.upToCents === null ? null : m.upToCents * 12);
      if (i === 0) return;
      const prev = annual[i - 1]!;
      let exact = new Decimal(0);
      for (let k = 1; k <= i; k++) {
        exact = exact.plus(new Decimal(annual[k]!.rate).minus(annual[k - 1]!.rate).mul(annual[k - 1]!.upToCents!));
      }
      expect(b.deductionCents).toBe(exact.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
      expect(prev.upToCents).not.toBeNull();
    });
  });

  it('desconto simplificado mensal = 25% da faixa isenta', () => {
    expect(RULES_2026.monthly.simplifiedDiscountCents * 4).toBe(RULES_2026.monthly.brackets[0]!.upToCents);
  });
});

// Parcela isenta de 65 anos (Lei 7.713/1988, art. 6º, XV, i: R$ 1.903,98 por mês).
// Vale só para proventos de aposentadoria, pensão, reserva remunerada ou reforma.
// Incidente IR-002 (Calculadora AC4 v103): a isenção era aplicada sem separar a renda elegível.
describe('Parcela isenta de 65 anos', () => {
  it('M65-01: proventos de reserva → R$ 1.903,98 saem da base e da faixa do redutor', () => {
    const r = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 1_000_000, retirement65IncomeCents: 1_000_000, mode: 'simplified' });
    expect(r.calculationBaseCents).toBe(748_882);
    expect(r.taxCents).toBe(115_070);
    expect(r.calculationTrace[0]).toMatchObject({ ruleId: 'irpf.2026.mensal.isencao65', valueCents: 190_398 });
    expect(r.legalReferences.some(ref => ref.ruleId === 'irpf.2026.mensal.isencao65' && ref.provision.startsWith('art. 6º, XV'))).toBe(true);
  });

  it('M65-02: salário da ativa não recebe a parcela; provento elegível menor que o teto isenta só ele', () => {
    const ativa = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 1_000_000, mode: 'simplified' });
    expect(ativa.taxCents).toBe(167_429);
    expect(ativa.calculationTrace.some(t => t.ruleId === 'irpf.2026.mensal.isencao65')).toBe(false);
    const parcial = computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 1_000_000, retirement65IncomeCents: 100_000, mode: 'simplified' });
    expect(parcial.calculationBaseCents).toBe(839_280);
    expect(parcial.taxCents).toBe(139_929);
  });

  it('M65-03: provento elegível maior que o rendimento é recusado', () => {
    expect(() => computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 100_000, retirement65IncomeCents: 100_001 })).toThrow(RangeError);
  });

  it('A65-01: ajuste anual com 12 meses de direito → 12 × R$ 1.903,98 fora dos tributáveis (sem o 13º)', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 12_000_000, withholdingCents: 0, retirement65: { incomeCents: 12_000_000, months: 12 } });
    expect(r.taxableIncomeCents).toBe(9_715_224);
    expect(r.simplified!.calculationTrace[0]).toMatchObject({ ruleId: 'irpf.2026.anual.isencao65', valueCents: 2_284_776 });
    expect(r.simplified!.assessedTaxCents).toBe(1_096_121);
    expect(r.best!.model).toBe('simplified');
  });

  it('A65-02: direito em parte do ano limita a parcela aos meses', () => {
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 3_000_000, withholdingCents: 0, retirement65: { incomeCents: 3_000_000, months: 5 } });
    expect(r.taxableIncomeCents).toBe(3_000_000 - 5 * 190_398);
  });

  it('A65-04: 13º de aposentadoria 65+ tem parcela isenta própria, informativa, sem mudar o ajuste', () => {
    const input = { calendarYear: 2026, taxableIncomeCents: 12_000_000, withholdingCents: 0,
      exclusive: { decimoCents: 1_000_000, decimoWithholdingCents: 150_000 } };
    const sem = computeAnnualAdjustment({ ...input, retirement65: { incomeCents: 12_000_000, months: 12 } });
    const com = computeAnnualAdjustment({ ...input, retirement65: { incomeCents: 12_000_000, months: 12, decimoCents: 1_000_000 } });
    expect(com.retirement65Exempt).toEqual({ annualCents: 2_284_776, decimoCents: 190_398, totalCents: 2_475_174 });
    expect(com.best!.assessedTaxCents).toBe(sem.best!.assessedTaxCents);
    expect(com.warnings.join(' ')).toContain('art. 700, IV');
    expect(sem.retirement65Exempt.decimoCents).toBe(0);
  });

  it('A65-05: 13º menor que o limite isenta só o valor; sem meses de direito, nada; acima do 13º total é recusado', () => {
    const base = { calendarYear: 2026, taxableIncomeCents: 3_000_000, withholdingCents: 0, exclusive: { decimoCents: 150_000, decimoWithholdingCents: 0 } };
    expect(computeAnnualAdjustment({ ...base, retirement65: { incomeCents: 3_000_000, months: 2, decimoCents: 150_000 } }).retirement65Exempt.decimoCents).toBe(150_000);
    const zero = computeAnnualAdjustment({ ...base, retirement65: { incomeCents: 0, months: 0, decimoCents: 150_000 } });
    expect(zero.retirement65Exempt.totalCents).toBe(0);
    expect(zero.warnings.join(' ')).toContain('sem meses de direito');
    expect(() => computeAnnualAdjustment({ ...base, retirement65: { incomeCents: 0, months: 1, decimoCents: 150_001 } })).toThrow(RangeError);
  });

  it('A65-03: meses fora de 0–12 são recusados', () => {
    expect(() => computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 1_000_000, withholdingCents: 0, retirement65: { incomeCents: 1, months: 13 } })).toThrow(RangeError);
  });
});

it('A26-12: triagem de altas rendas soma 13º e demais rendimentos uma única vez, antes da isenção por idade', () => {
  const input = { calendarYear: 2026, taxableIncomeCents: 55_000_000, withholdingCents: 0,
    retirement65: { incomeCents: 30_000_000, months: 12 }, otherIncomeCents: 2_000_000,
    exclusive: { decimoCents: 3_000_000, decimoWithholdingCents: 100_000 } };
  const atLimit = computeAnnualAdjustment(input);
  expect(atLimit.status).toBe('complete');
  expect(atLimit.best).toEqual(computeAnnualAdjustment({ ...input, otherIncomeCents: 0 }).best);
  expect(computeAnnualAdjustment({ ...input, unclassifiedIncomeCents: 1 }).status).toBe('blocked');
  expect(computeAnnualAdjustment({ ...input, otherIncomeCents: 2_000_001 }).best).toBeNull();
  expect(() => computeAnnualAdjustment({ ...input, otherIncomeCents: -1 })).toThrow(RangeError);
});

it('HT01: exercício 2027 não habilita o ano-calendário 2027 sem pacote', () => {
  expect(rulesFor(2026)?.fiscalYear).toBe(2027);
  expect(rulesFor(2027)).toBeNull();
  const input = { calendarYear: 2027, taxableIncomeCents: 600_000 };
  expect(computeMonthlyWithholding(input)).toMatchObject({
    status: 'blocked', ruleVersion: null, taxCents: 0,
  });
  expect(computeAnnualAdjustment({ ...input, withholdingCents: 12_300 })).toMatchObject({
    status: 'blocked', fiscalYear: null, ruleVersion: null,
    best: null, complete: null, simplified: null,
    projectedRefundCents: 0, projectedTaxDueCents: 0,
  });
});

describe('Ajuste anual 2025 — casos manuais', () => {
  const adjust = (input: object) => computeAnnualAdjustment({ calendarYear: 2025, taxableIncomeCents: 0, withholdingCents: 0, ...input });

  it('A25-01: compara completa e simplificada com o teto de R$ 16.754,34', () => {
    const r = adjust({ taxableIncomeCents: 10_000_000, withholdingCents: 900_000, officialPensionCents: 1_100_000, dependents: 1 });
    expect(r).toMatchObject({ status: 'complete', fiscalYear: 2026, ruleVersion: 'irpf-2025.1', projectedTaxDueCents: 303_878 });
    expect(r.simplified).toMatchObject({ deductionsCents: 1_675_434, calculationBaseCents: 8_324_566, assessedTaxCents: 1_203_878 });
    expect(r.complete?.assessedTaxCents).toBe(1_299_557);
    expect(r.best?.model).toBe('simplified');
  });

  it('A25-02: R$ 60.000,00 paga imposto, porque a redução só existe a partir de 2026', () => {
    const r = adjust({ taxableIncomeCents: 6_000_000 });
    expect(r.simplified).toMatchObject({ tableTaxCents: 274_503, reductionCents: 0, assessedTaxCents: 274_503 });
    expect(r.simplified?.calculationTrace.some(t => t.step.startsWith('Redução'))).toBe(false);
  });

  it('A25-03: a faixa isenta vai até R$ 28.467,20', () => {
    expect(adjust({ taxableIncomeCents: 2_846_720 }).complete?.assessedTaxCents).toBe(0);
    expect(adjust({ taxableIncomeCents: 2_846_800 }).complete?.assessedTaxCents).toBe(6);
  });

  it('A25-04: a triagem de altas rendas não se aplica a 2025', () => {
    expect(adjust({ taxableIncomeCents: 70_000_000 }).status).toBe('complete');
  });

  it('A25-05: a parcela isenta de 65 anos continua em R$ 1.903,98 por mês', () => {
    expect(adjust({ taxableIncomeCents: 6_000_000, retirement65: { incomeCents: 6_000_000, months: 12 } }).retirement65Exempt.annualCents).toBe(2_284_776);
  });

  it('a tabela anual é a soma de quatro meses da tabela antiga e oito da nova, e é contínua', () => {
    const { brackets } = RULES_2025.annual;
    expect(brackets[0]!.upToCents).toBe(4 * 225_920 + 8 * 242_880);
    brackets.slice(1).forEach((b, i) => {
      const previous = brackets[i]!;
      const limit = new Decimal(previous.upToCents!);
      const gap = limit.mul(b.rate).minus(b.deductionCents).minus(limit.mul(previous.rate).minus(previous.deductionCents));
      expect(gap.abs().lte(1)).toBe(true);
    });
  });

  it('só cita referências do próprio ano', () => {
    const r = adjust({ taxableIncomeCents: 6_000_000 });
    expect(r.legalReferences.length).toBeGreaterThan(0);
    expect(r.legalReferences.every(ref => ref.ruleId.startsWith('irpf.2025.'))).toBe(true);
    expect(r.complete?.calculationTrace.every(t => t.ruleId === null || r.legalReferences.some(ref => ref.ruleId === t.ruleId))).toBe(true);
  });
});

describe('Várias fontes pagadoras', () => {
  const payer = { name: '', taxableCents: 4_800_000, withholdingCents: 0, officialPensionCents: 0, decimoCents: 0, decimoWithholdingCents: 0 };

  it('A26-16: duas fontes de R$ 4.000,00 sem retenção geram imposto no ajuste', () => {
    const totals = sumPayers([payer, payer])!;
    expect(computeMonthlyWithholding({ calendarYear: 2026, taxableIncomeCents: 400_000 }).taxCents).toBe(0);
    const r = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: totals.taxableCents, withholdingCents: totals.withholdingCents });
    expect(r.projectedTaxDueCents).toBe(1_064_434);
  });

  it('recusa soma fora do intervalo exato', () => {
    expect(sumPayers([{ ...payer, taxableCents: Number.MAX_SAFE_INTEGER }, payer])).toBeNull();
  });
});

describe('tributação mínima de altas rendas (Lei 9.250/1995, art. 16-A)', () => {
  const high = (over: Partial<Parameters<typeof computeAnnualAdjustment>[0]> = {}) => computeAnnualAdjustment({
    calendarYear: 2026, taxableIncomeCents: 12_000_000, withholdingCents: 2_000_000, otherIncomeCents: 78_000_000,
    highIncome: { excludedIncomeCents: 0, definitiveTaxCents: 0, dividendWithholdingCents: 1_000_000 }, ...over,
  });

  it('HT08: mantém o mínimo parcial nos empates de meio centavo e nos centavos vizinhos', () => {
    // TAX-004 em aberto. Em reais, base = 600.300 + 600i e taxa = (1 + 2i)/20.000.
    // Em centavos, mínimo bruto = 3.001,5 + 6.006i + 6i². Um centavo de base
    // altera o bruto em 0,10 a 0,30 centavo, separando os lados do empate.
    for (let i = 0; i < 1_000; i++) {
      const lower = 3_001 + 6_006 * i + 6 * i * i;
      for (const delta of [-1, 0, 1]) {
        const baseCents = 60_030_000 + 60_000 * i + delta;
        const expected = delta < 0 ? lower : lower + 1;
        const r = high({ otherIncomeCents: baseCents - 12_000_000 });
        const context = String(baseCents);
        expect(r.status, context).toBe('partial');
        expect(r.warnings.some(w => w.startsWith('Imposto mínimo') && w.includes('meio para cima')), context).toBe(true);
        for (const option of [r.complete, r.simplified]) {
          expect(option?.minimumTax?.grossCents, context).toBe(expected);
          expect(option?.calculationTrace.find(t => t.step === 'Imposto mínimo')?.valueCents, context).toBe(expected);
        }
      }
    }
  });

  // Referências do Ministério da Fazenda em docs/tax/TEST-VECTORS.md, antes dos créditos.
  it.each([
    ['A26-21', 63_000_000, 75_000_000, '2.5', 1_875_000],
    ['A26-22', 93_000_000, 105_000_000, '7.5', 7_875_000],
  ] as const)('%s: confere a alíquota e o mínimo bruto da tabela oficial',
    (_id, otherIncomeCents, baseCents, ratePercent, grossCents) => {
      const r = high({ otherIncomeCents });
      expect(r.best?.minimumTax).toMatchObject({ baseCents, ratePercent, grossCents });
      expect(r.status).toBe('partial');
    });

  it('A26-17: base de 900 mil paga 5%, menos o imposto do ajuste e a retenção de dividendos', () => {
    const r = high();
    expect(r.best).toMatchObject({ assessedTaxCents: 1_724_434, minimumTax: {
      baseCents: 90_000_000, ratePercent: '5', grossCents: 4_500_000, additionalCents: 2_775_566, balanceCents: 1_775_566 } });
    expect(r.projectedTaxDueCents).toBe(1_500_000);
    expect(r.status).toBe('partial');
  });

  it('A26-18: a partir de 1,2 milhão a alíquota é 10%', () => {
    const below = high({ otherIncomeCents: 107_999_998 });
    expect(below.best?.calculationTrace.find(t => t.step === 'Imposto mínimo')).toMatchObject({
      valueCents: 11_999_999,
      detail: '1.199.999,98 × 10% × (1.199.999,98 − 600.000,00) ÷ 600.000,00',
    });
    const r = high({ otherIncomeCents: 108_000_000 });
    expect(r.best?.calculationTrace.find(t => t.step === 'Imposto mínimo')?.detail).toBe('1.200.000,00 × 10%');
    expect(r.best?.minimumTax).toMatchObject({ ratePercent: '10', grossCents: 12_000_000 });
    expect(high({ otherIncomeCents: 188_000_000 }).best?.minimumTax?.grossCents).toBe(20_000_000);
  });

  it('A26-19: o que a lei deixa fora sai da base; no limite exato não há mínimo', () => {
    const none = { definitiveTaxCents: 0, dividendWithholdingCents: 0 };
    const r = high({ highIncome: { excludedIncomeCents: 30_000_000, ...none } });
    expect(r.best?.minimumTax).toBeNull();
    expect(r.status).toBe('complete');
    // Com retenção informada, o motor aguarda conferência sem antecipar a restituição.
    const retained = high({ highIncome: { ...none, excludedIncomeCents: 30_000_000, dividendWithholdingCents: 1_000_000 } });
    expect(retained).toMatchObject({ status: 'partial', projectedTaxDueCents: 0, projectedRefundCents: 275_566 });
    expect(retained.best?.minimumTax).toBeNull();
    expect(retained.missingData.some(item => item.includes('não entrou no saldo'))).toBe(true);
    const above = high({ highIncome: { excludedIncomeCents: 29_999_999, ...none } });
    expect(above.best?.minimumTax).toMatchObject({ baseCents: 60_000_001, additionalCents: 0 });
  });

  it.each([
    ['A26-23', 2_499_999, 1, 0],
    ['A26-24', 2_500_000, 0, 0],
    ['A26-25', 2_500_001, 0, 1],
  ] as const)('%s: antecipa dividendos uma vez e preserva o sinal no centavo',
    (_id, dividendWithholdingCents, projectedTaxDueCents, projectedRefundCents) => {
      const r = high({ highIncome: { excludedIncomeCents: 0, definitiveTaxCents: 0, dividendWithholdingCents } });
      expect(r).toMatchObject({ status: 'partial', projectedTaxDueCents, projectedRefundCents });
      expect(r.best?.model).toBe('simplified');
      expect(r.best?.minimumTax?.additionalCents).toBe(2_775_566);
      // A retenção supera o complemento da completa, mas não o da opção selecionada.
      expect(r.complete?.minimumTax?.balanceCents).toBeLessThan(0);
      expect(r.warnings.some(w => /dividendos/i.test(w) && /sobra/i.test(w))).toBe(false);
    });

  it('A26-26: aplica o piso antes da antecipação e sinaliza a sobra na estimativa', () => {
    const r = high({ highIncome: { excludedIncomeCents: 0, definitiveTaxCents: 5_000_000, dividendWithholdingCents: 500_000 } });
    expect(r.best?.minimumTax).toMatchObject({ additionalCents: 0, balanceCents: -500_000 });
    expect(r).toMatchObject({ status: 'partial', projectedTaxDueCents: 0, projectedRefundCents: 775_566 });
    expect(r.warnings.some(w => /dividendos/i.test(w) && /sobra/i.test(w))).toBe(true);
  });

  it('A26-20: imposto do 13º e pago em definitivo abatem, sem complemento negativo', () => {
    const r = high({ exclusive: { decimoCents: 1_000_000, decimoWithholdingCents: 100_000 },
      highIncome: { excludedIncomeCents: 1_000_000, definitiveTaxCents: 400_000, dividendWithholdingCents: 0 } });
    expect(r.best?.minimumTax).toMatchObject({ baseCents: 90_000_000, additionalCents: 2_275_566 });
    const paid = high({ highIncome: { excludedIncomeCents: 0, definitiveTaxCents: 5_000_000, dividendWithholdingCents: 0 } });
    expect(paid.best?.minimumTax?.additionalCents).toBe(0);
    expect(paid.projectedRefundCents).toBe(275_566);
  });

  it('não vale para 2025 e recusa exclusão maior que os outros rendimentos', () => {
    expect(high({ calendarYear: 2025 }).best?.minimumTax).toBeNull();
    expect(() => high({ highIncome: { excludedIncomeCents: 78_000_001, definitiveTaxCents: 0, dividendWithholdingCents: 0 } })).toThrow(RangeError);
  });
});
