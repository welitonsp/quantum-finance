export function annualFixture(inconsistent = false, partial = false, full2026 = false, model: 'generic' | 'goias' = 'generic') {
  const cells: [number, number, string][] = [
    [300, 545, 'FICHA FINANCEIRA ANUAL'], [630, 525, 'Referencia:'], [700, 525, partial || full2026 ? '2026' : '2031'],
    [36, 505, 'Nome: Cadastro Ficticio Nao Exibir'], [36, 480, 'Codigo'], [80, 480, 'Prov/Desc'],
  ];
  const labels = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez', 'Total'];
  for (const [i, label] of labels.entries()) cells.push([250 + i * 40, 480, label]);
  const base = Array<number>(12).fill(500000);
  const extra = [null, 10000, null, 0, ...Array<null>(8).fill(null)];
  const discounts = Array<number>(12).fill(100000);
  if (partial) {
    base.fill(800000, 0, 6).fill(0, 6);
    discounts.fill(90000, 0, 6).fill(0, 6);
    extra[1] = null;
    extra[5] = 10000;
  }
  if (full2026) {
    base.fill(800000);
    discounts.fill(90000);
    extra.fill(null);
    extra[5] = 10000;
  }
  const gross = base.map((n, i) => n + (extra[i] ?? 0));
  const net = gross.map((n, i) => n - discounts[i]!);
  function row(label: string, y: number, values: (number | null)[], corrupt = false) {
    cells.push([36, y, label]);
    const total = values.reduce<number>((sum, n) => sum + (n ?? 0), 0) + Number(corrupt);
    for (const [i, n] of [...values, total].entries()) {
      if (n === null) continue;
      const amount = (n / 100).toFixed(2).replace('.', ',');
      cells.push([267 + i * 40 - amount.length * 4.8, y, amount]);
    }
  }
  row(model === 'goias' ? '900001 Subsidio' : '900001 Base de exemplo', 460, base);
  row(model === 'goias' ? '900002 AC4 servico extraordinario' : '900002 Extra de exemplo', 440, extra);
  cells.push([80, 430, 'em folha']);
  row('TOTAL PROVENTOS', 410, gross);
  row(model === 'goias' ? '900003 IRRF' : '900003 Desconto de exemplo', 390, discounts);
  row('TOTAL DESCONTOS', 370, discounts);
  row('TOTAL LIQUIDO', 350, net, inconsistent);
  const contents = cells.map(([x, y, value]) => `BT /F1 8 Tf 1 0 0 1 ${x} ${y} Tm (${value}) Tj ET`).join('\n') + '\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 570] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    `<< /Length ${Buffer.byteLength(contents)} >>\nstream\n${contents}endstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf);
}

export const statement = (id: string, taxable: string, withheld: string) => `<body style="font:11px sans-serif">
<p>MINISTÉRIO DA FAZENDA</p><p>Comprovante de Rendimentos Pagos e de Imposto sobre a Renda Retido na Fonte</p><p>Exercício de 2027 Ano-calendário de 2026</p>
${[['1. Fonte Pagadora Pessoa Jurídica ou Pessoa Física'], [`CNPJ/CPF ${id}`], ['2. Pessoa Física Beneficiária dos Rendimentos'], ['CPF 000.000.000-00'],
    ['3. Rendimentos Tributáveis, Deduções e Imposto sobre a Renda Retido na Fonte', 'Valores em reais'], ['1. Total dos rendimentos (inclusive férias)', taxable],
    ['2. Contribuição previdenciária oficial', '0,00'], ['3. Contribuição a entidades de previdência complementar e a fundos (Fapi)', '0,00'],
    ['4. Pensão alimentícia', '0,00'], ['5. Imposto sobre a renda retido na fonte', withheld],
    ['4. Rendimentos Isentos e Não Tributáveis', 'Valores em reais'], ['1. Parcela isenta', '0,00'],
    ['5. Rendimentos Sujeitos à Tributação Exclusiva', 'Valores em reais'], ['1. Décimo terceiro salário', '0,00'],
    ['2. Imposto sobre a renda retido na fonte sobre 13º salário', '0,00'], ['3. Outros', '0,00'],
    ['6. Rendimentos Recebidos Acumuladamente'], ['7. Informações Complementares'], ['8. Responsável pelas Informações']]
    .map(([l, v = '']) => `<div style="display:flex;justify-content:space-between"><span>${l}</span><span>${v}</span></div>`).join('')}</body>`;
