import { expect, test } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

function rotatedFixture(missing = false) {
  // Coordenadas na página visível, com o texto e o papel rotacionados em 90° no PDF.
  const contents = (cells: [number, number, string][]) => cells.map(
    ([left, top, text]) => `BT /F1 10 Tf 0 1 -1 0 ${top} ${left} Tm (${text}) Tj ET`,
  ).join('\n') + '\n';
  const one = contents([
    [610, 100, 'Referencia'], [610, 112, 'Janeiro/2037'],
    [113, 142, 'PROVENTOS/DESCONTOS'], [410, 142, 'QTDE'], [778, 142, 'VALOR'],
    [38, 162, '910001 Rubrica ficticia de provento'], [416, 168, '1'], [770, 168, '5.000,00'],
    [38, 192, '920001 Desconto ficticio da primeira pagina'], [416, 198, '2 de 6'], [770, 198, '400,00'],
    [36, 214, 'DESCONTO'],
  ]);
  const carry: [number, number, string][] = missing ? [] : [
    [38, 46, '920002 Desconto ficticio da segunda pagina'], [416, 46, '1'], [770, 46, '600,00'],
  ];
  const two = contents([
    ...carry, [38, 100, 'OUTRO VALOR'], [231, 100, 'Rendimentos'], [423, 100, 'Descontos'], [616, 100, 'Liquido'],
    [38, 112, '9.000,00'], [231, 112, '5.000,00'], [423, 112, '1.000,00'], [616, 112, '4.000,00'],
  ]);
  const stream = (text: string) => `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}endstream`;
  const page = (id: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Rotate 90 /Resources << /Font << /F1 4 0 R >> >> /Contents ${id} 0 R >>`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>', page(5),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', stream(one), page(7), stream(two),
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const start = Buffer.byteLength(pdf);
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return start;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return Buffer.from(pdf + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

test('lê a impressão girada do RHNet e recusa a segunda página incompleta', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  const section = page.getByRole('region', { name: 'Conferência do RHNet', exact: true });
  const select = async (name: 'Importar PDF' | 'Importar outro PDF', missing: boolean) => {
    const fileChooser = page.waitForEvent('filechooser');
    await section.getByRole('button', { name, exact: true }).click();
    await (await fileChooser).setFiles({ name: 'impressao-ficticia.pdf', mimeType: 'application/pdf', buffer: rotatedFixture(missing) });
  };
  await select('Importar PDF', false);
  await expect(section.getByRole('status')).toHaveText('Totais conferidos até o centavo.');
  await expect(section.getByText('01/2037', { exact: true })).toBeVisible();
  await expect(section.getByText(/^R\$\s*4\.000,00$/)).toBeVisible();
  await select('Importar outro PDF', true);
  await expect(section.getByRole('alert')).toContainText('Não foi possível conferir todas as rubricas');
  await expect(section.getByRole('list', { name: 'Rubricas conferidas' })).toHaveCount(0);
});
