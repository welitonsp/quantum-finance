/** Fatura fictícia no formato que o leitor do Itaú reconhece: lojas e valores inventados. */
export interface SyntheticInvoice {
  /** DD/MM/AAAA */
  due: string;
  /** Total impresso, ex.: "150,00". */
  total: string;
  /** [DD/MM, loja, valor] */
  rows: Array<[string, string, string]>;
}

export function syntheticItauInvoicePdf({ due, total, rows }: SyntheticInvoice): Buffer {
  const at = (x: number, y: number, text: string) => `BT /F1 9 Tf 1 0 0 1 ${x} ${y} Tm (${text}) Tj ET`;
  const text = [
    at(36, 800, 'FATURA FICTICIA - SOMENTE TESTE'),
    at(36, 780, `Vencimento: ${due}`),
    at(300, 780, 'Total desta fatura'), at(480, 780, total),
    at(36, 740, 'Lançamentos: compras e saques'),
    ...rows.flatMap(([date, shop, value], i) => {
      const y = 720 - i * 18;
      return [at(36, y, date), at(63, y, shop), at(206, y, value)];
    }),
    at(36, 720 - rows.length * 18, 'Total dos lançamentos atuais'),
    at(206, 720 - rows.length * 18, total),
  ].join('\n') + '\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(text, 'latin1')} >>\nstream\n${text}endstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = Buffer.byteLength(pdf, 'latin1');
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
