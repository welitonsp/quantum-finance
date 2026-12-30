/** Fatura fictícia no formato que o leitor do Itaú reconhece: lojas e valores inventados. */
export interface SyntheticInvoice {
  /** DD/MM/AAAA */
  due: string;
  /** Total impresso, ex.: "150,00". */
  total: string;
  /** [DD/MM, loja, valor, símbolo ao lado da data] */
  rows: Array<[string, string, string, PurchaseMark?]>;
  /** Nome e final impressos antes da linha de número N, ex.: { 0: 'FULANA (final 1111)' }. */
  holders?: Record<number, string>;
}

/** Os três símbolos da fatura, pelo tamanho em pixels da imagem. */
const MARKS = { celular: [90, 85], virtual: [34, 36], senha: [34, 34] } as const;
export type PurchaseMark = keyof typeof MARKS;

export function syntheticItauInvoicePdf({ due, total, rows, holders = {} }: SyntheticInvoice): Buffer {
  const at = (x: number, y: number, text: string) => `BT /F1 9 Tf 1 0 0 1 ${x} ${y} Tm (${text}) Tj ET`;
  let y = 738;
  const next = () => (y -= 18);
  const lines = rows.flatMap(([date, shop, value, mark], i) => [
    ...(holders[i] ? [at(36, next(), holders[i])] : []),
    at(36, next(), date), at(63, y, shop), at(206, y, value),
    ...(mark ? [`q 9 0 0 9 25 ${y - 2} cm /${mark} Do Q`] : []),
  ]);
  const text = [
    at(36, 800, 'FATURA FICTICIA - SOMENTE TESTE'),
    at(36, 780, `Vencimento: ${due}`),
    at(300, 780, 'Total desta fatura'), at(480, 780, total),
    at(36, 740, 'Lançamentos: compras e saques'),
    ...lines,
    at(36, next(), 'Total dos lançamentos atuais'), at(206, y, total),
  ].join('\n') + '\n';
  const marks = Object.entries(MARKS);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> /XObject << ${marks.map(([name], i) => `/${name} ${6 + i} 0 R`).join(' ')} >> >> /Contents 5 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(text, 'latin1')} >>\nstream\n${text}endstream`,
    ...marks.map(([, [width, height]]) => {
      const bits = '5'.repeat(Math.ceil(width / 8) * height * 2);
      return `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ImageMask true /BitsPerComponent 1 /Filter /ASCIIHexDecode /Length ${bits.length + 1} >>\nstream\n${bits}>\nendstream`;
    }),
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
