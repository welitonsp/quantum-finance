import type { AnnualPayroll } from './parseRhnetAnnual';
import { earningTypeLabels, earningTypes, type EarningChoices } from './annualEarningsComposition';
import { annualPayrollReport, formatPayrollReportMoney } from './annualPayrollReport';

const rowsPerPage = 32;
// Fontes PDF padrão com WinAnsi. Octais mantêm o arquivo ASCII e os offsets exatos.
const literal = (s: string) => s.replace(/[()\\\u0080-\u00ff]/g, c =>
  '\\' + c.charCodeAt(0).toString(8).padStart(3, '0'));
const label = (x: number, y: number, size: number, s: string, bold = false) =>
  `BT /F${bold ? 2 : 1} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${literal(s)}) Tj ET`;

export function annualPayrollPdf(
  payroll: AnnualPayroll,
  filters: Parameters<typeof annualPayrollReport>[1],
  choices: EarningChoices = {},
): Uint8Array<ArrayBuffer> | null {
  const { year } = payroll;
  const { month } = filters;
  if (!/^20\d{2}$/.test(year) || (month !== null && (!Number.isInteger(month) || month < 0 || month > 11))) return null;
  const { rows, gross, discounts, net, byType } = annualPayrollReport(payroll, filters, choices);
  const hasEarnings = rows.some(r => r.type !== null);
  if (!rows.length || rows.some(r => !/^\d{6,7}$/.test(r.code) || (r.nature !== 'Provento' && r.nature !== 'Desconto'))) return null;
  const period = month === null ? `Ano ${year}` : `${String(month + 1).padStart(2, '0')}/${year}`;
  const pages = Math.ceil(rows.length / rowsPerPage);
  const fontResources = '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >>';
  const pageIds = Array.from({ length: pages }, (_, i) => 5 + 2 * i);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages} /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] >>`,
    ...['Helvetica', 'Helvetica-Bold'].map(font => `<< /Type /Font /Subtype /Type1 /BaseFont /${font} /Encoding /WinAnsiEncoding >>`),
  ];
  pageIds.forEach((id, page) => {
    const stream = [
      '0.12 0.22 0.35 rg',
      label(48, 788, 19, 'Relatório de rubricas', true),
      label(48, 767, 10, `Quantum Finance | ${period} | ${rows.length} linhas no recorte`),
      label(48, 746, 10, 'Valores da ficha financeira. Não comprova depósito.'),
      '0.88 0.91 0.95 rg 48 674 499 55 re f 0.12 0.22 0.35 rg',
      label(60, 708, 9, 'Proventos do recorte'),
      label(224, 708, 9, 'Descontos do recorte'),
      label(388, 708, 9, 'Diferença do recorte'),
      label(60, 689, 11, formatPayrollReportMoney(gross), true),
      label(224, 689, 11, formatPayrollReportMoney(discounts), true),
      label(388, 689, 11, formatPayrollReportMoney(net), true),
      ...(hasEarnings ? earningTypes.flatMap((type, i) => [
        label(60 + (i % 3) * 164, 662 - Math.floor(i / 3) * 24, 8, `${earningTypeLabels[type]} no recorte`),
        label(60 + (i % 3) * 164, 651 - Math.floor(i / 3) * 24, 9, formatPayrollReportMoney(byType[type]), true),
      ]) : []),
      label(60, 610, 10, 'Código da rubrica', true),
      label(170, 610, 10, 'Natureza', true),
      label(260, 610, 10, 'Tipo de provento', true),
      label(400, 610, 10, 'Valor na ficha (BRL)', true),
      ...rows.slice(page * rowsPerPage, (page + 1) * rowsPerPage).flatMap((row, i) => {
        const y = 588 - i * 16;
        return [
          '0.92 0.94 0.96 RG',
          `48 ${y - 6} m 547 ${y - 6} l S`,
          label(60, y, 10, row.code),
          label(170, y, 10, row.nature),
          label(260, y, 10, row.type ? earningTypeLabels[row.type] : '-'),
          label(400, y, 10, formatPayrollReportMoney(BigInt(row.cents))),
        ];
      }),
      label(48, 60, 9, 'Relatório local do recorte. Não inclui dados cadastrais.'),
      label(450, 60, 9, `Página ${page + 1} de ${pages}`),
      '',
    ].join('\n');
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ${fontResources} /Contents ${id + 1} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  });
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
