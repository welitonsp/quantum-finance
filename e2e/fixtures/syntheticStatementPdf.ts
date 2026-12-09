/** One vector-text page with no accounts, names, metadata or bank identifiers. */
export function syntheticStatementPdf(): Buffer {
  const text = [
    'BT /F1 11 Tf 1 0 0 1 36 796 Tm (FATURA FICTICIA - SOMENTE TESTE) Tj ET',
    'BT /F1 11 Tf 1 0 0 1 36 776 Tm (Vencimento: 10/01/2027) Tj ET',
    'BT /F1 11 Tf 1 0 0 1 36 744 Tm (29/12 Mercado ficticio 1.234,56) Tj ET',
    'BT /F1 11 Tf 1 0 0 1 320 744 Tm (03/01 Estorno ficticio -7,04) Tj ET',
    'BT /F1 11 Tf 1 0 0 1 36 724 Tm (31/02 Data invalida 12,34) Tj ET',
  ].join('\n') + '\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}endstream`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf);
}
