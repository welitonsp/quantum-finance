import Decimal from 'decimal.js';
import { formatBRL } from '../../shared/types/money';
import { suggestEarningType, earningTypeLabels, foldRubric, isAc4 } from './annualEarningsComposition';
import { suggestIncomeTaxType, suggestTaxDeductionType, incomeTaxLabels, taxDeductionLabels } from './annualTaxSummary';
import { deductionBasis, incomeBasis } from './taxBasis';
import { isMilitaryPension } from './pension';
import type { AnnualPayroll } from './parseRhnetAnnual';

type Row = AnnualPayroll['rubrics'][number];

export function rubricHint(row: Pick<Row, 'nature' | 'description'> & { code?: string }) {
  const name = foldRubric(row.description);
  if (row.nature === 'Desconto') {
    const kind = suggestTaxDeductionType(name) ?? 'pending';
    const special = isMilitaryPension(name);
    return { label: special ? 'Proteção social militar · confira a discriminação no informe' : taxDeductionLabels[kind],
      basis: special ? null : deductionBasis(kind) };
  }
  if (isAc4(name)) return { label: 'AC4 · serviço extraordinário. Confira o enquadramento no informe da fonte. Em Goiás, compare com as diárias e ajudas de custo do quadro 4, item 3.', basis: null };
  const kind = suggestIncomeTaxType(name) ?? 'pending';
  const earning = suggestEarningType(name, row.code);
  return { label: (earning ? earningTypeLabels[earning] + ' · ' : '') + incomeTaxLabels[kind], basis: incomeBasis(name, kind) };
}

export default function RubricGuide({ row }: { row: Row }) {
  const { label, basis } = rubricHint(row);
  const count = row.months.filter(v => v !== null && v !== undefined).length;
  return <div className="space-y-1 rounded-xl bg-quantum-cardHover p-3 [overflow-wrap:anywhere]">
    <p><strong>{row.nature === 'Provento' ? 'Soma ao bruto' : 'Desconto em folha'}</strong> · {label}</p>
    <p>{count} meses com registro {count > 0 && <>· Média {formatBRL(new Decimal(row.total).div(count).round().toNumber())}</>}
      {' '}· Efeito direto no líquido do período {formatBRL(row.nature === 'Desconto' ? -row.total : row.total)}</p>
    <p>Sugestão pelo nome, sem mudar a classificação. {basis ? <a href={basis.url} target="_blank" rel="noopener noreferrer" className="underline">
      {basis.norm} · {basis.provision} · referência conferida em 17/12/2026</a> : 'Tratamento fiscal a confirmar.'}</p>
    <p>Confirme a incidência previdenciária com a fonte pagadora.</p>
  </div>;
}
