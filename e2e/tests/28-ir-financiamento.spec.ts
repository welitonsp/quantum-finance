import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('IR · lê o extrato do financiamento e diz onde declarar, sem gravar', async ({ page, context }) => {
  // Documento gerado em memória no Chromium. Contrato, CPF e valores fictícios.
  const rows = [
    ['Número do Contrato', '000000000000-0'], ['CPF', '000.000.000-00'], ['Nome', 'CAIXA ECONOMICA FEDERAL'],
    ['Exercício', '2026'], ['Ano Base', '2025'], ['Amortização', '6.000,00'], ['Juros / Correção Monetária', '3.500,50'],
    ['Seguros', '0,00'], ['Taxas + FCVS', '0,00'], ['Mora', '0,00'], ['Multa', '0,00'], ['Diferença Teórico / Pago', '0,00'],
    ['Total FGHAB', '99,50'], ['Total Pago no Exercício (Mutuário)', '9.600,00'],
    ['Saldo Devedor em 31/12/2025', '80.000,00'], ['Encargos em Atraso em 31/12/2025', '0,00'],
  ];
  const documentPage = await context.newPage();
  await documentPage.setContent(`<h1>Extrato do Imposto de Renda</h1><table style="width:100%;font:12px sans-serif">${
    rows.map(([label, value]) => `<tr><td>${label}</td><td>${value}</td></tr>`).join('')}</table>`);
  const file = { name: 'extrato.pdf', mimeType: 'application/pdf', buffer: await documentPage.pdf() };
  await documentPage.close();

  await page.goto('/#/ir');
  await dismissOnboardingIfPresent(page);
  await page.getByText('Declarar o financiamento da casa', { exact: true }).click();
  const input = page.getByLabel('Selecionar extratos do financiamento');
  await input.setInputFiles(file);
  const guide = page.getByRole('region', { name: 'Como declarar' });
  await expect(guide).toContainText(/some R\$\s*9\.600,00/);
  await expect(guide).toContainText('Dívidas e Ônus Reais');
  await guide.getByLabel(/Valor da casa em 31\/12\/2024/).fill('150.000,00');
  await expect(guide.getByRole('status')).toContainText('159.600,00');
  for (const width of [320, 390, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (process.env.SHOT) { await guide.scrollIntoViewIfNeeded(); await page.screenshot({ path: `/tmp/ir-${width}.png` }); }
  }

  await input.setInputFiles([file, { ...file, name: 'copia.pdf' }]);
  await expect(page.getByText(/Não reconheci o documento/)).toBeVisible();
  await expect(guide).toHaveCount(0);
});
