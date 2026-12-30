/**
 * IR-004b — fundamento legal ao lado de cada tipo sugerido na ficha anual.
 *
 * Só cita norma conferida no texto oficial (Planalto, 17/12/2026). Quando a sugestão pelo nome
 * não basta para afirmar o enquadramento (indenizações, auxílios pagos em dinheiro, salário-família,
 * "outros descontos"), devolve `null`: a tela mostra "fundamento a revisar".
 * Nunca muda a classificação; é só informação para a pessoa conferir.
 */

import { isAc4 } from './annualEarningsComposition';
import type { IncomeTaxType, TaxDeductionType } from './annualTaxSummary';

export type TaxBasis = { norm: string; provision: string; url: string };

const L7713 = 'https://www.planalto.gov.br/ccivil_03/leis/l7713compilada.htm';
const L9250 = 'https://www.planalto.gov.br/ccivil_03/leis/l9250compilado.htm';
const L9532 = 'https://www.planalto.gov.br/ccivil_03/leis/l9532.htm';
const RIR2018 = 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/decreto/D9580.htm';

const DEDUCTION_BASIS: Readonly<Record<TaxDeductionType, TaxBasis | null>> = {
  withheld: { norm: 'Lei 9.250/1995', provision: 'art. 12, V (imposto retido compensado no ajuste)', url: L9250 },
  withheldDecimo: { norm: 'Decreto 9.580/2018 (RIR)', provision: 'art. 700, III (13º tributado só na fonte, fora do ajuste)', url: RIR2018 },
  officialPension: { norm: 'Lei 9.250/1995', provision: 'art. 8º, II, d', url: L9250 },
  privatePension: { norm: 'Lei 9.532/1997', provision: 'art. 11 (até 12% dos rendimentos tributáveis)', url: L9532 },
  health: { norm: 'Lei 9.250/1995', provision: 'art. 8º, II, a', url: L9250 },
  alimony: { norm: 'Lei 9.250/1995', provision: 'art. 8º, II, f (só a judicial ou por escritura pública)', url: L9250 },
  other: null,
  pending: null,
};

export function deductionBasis(type: TaxDeductionType): TaxBasis | null {
  return DEDUCTION_BASIS[type];
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();

/** Fundamento do tipo de provento sugerido; para isento, só quando o nome aponta um inciso certo. */
export function incomeBasis(description: string, type: IncomeTaxType): TaxBasis | null {
  if (type === 'taxable') return { norm: 'Lei 7.713/1988', provision: 'art. 3º, § 4º (tributável qualquer que seja o nome)', url: L7713 };
  if (type !== 'exempt') return null;
  const name = fold(description);
  if (isAc4(name)) return {
    norm: 'PGE-GO', provision: 'Despacho 914/2020, item 9 (AC4 de Goiás)',
    url: 'https://goias.gov.br/procuradoria/wp-content/uploads/sites/41/2018/05/Despacho914-7e1.pdf',
  };
  if (/DIARIA/.test(name)) return { norm: 'Lei 7.713/1988', provision: 'art. 6º, II (diárias de serviço eventual fora da sede)', url: L7713 };
  if (/AJUDA DE CUSTO/.test(name)) return { norm: 'Lei 7.713/1988', provision: 'art. 6º, XX (ajuda de custo de remoção)', url: L7713 };
  return null;
}
