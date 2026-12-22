import { test, expect } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('IR · lê PDF sintético, separa os planos e rejeita o ano repetido', async ({ page, context }) => {
  // Documento gerado em memória no Chromium. Identificadores fictícios.
  const documentPage = await context.newPage();
  const template = `<pre style="font: 12px monospace">
Exercicio de 2026 | Ano-calendario de 2025
1. Fonte pagadora 00.000.000/0000-00
2. Pessoa fisica beneficiaria 000.000.000-00
3. Rendimentos tributaveis *1.000,00 *12,00 *45,67 *0,00 *1,00
4. Rendimentos isentos
3. Diarias e ajudas de custo
*0,00 *0,00 *0,00 *0,00 *0,00 *0,00 *0,00 *0,00 *0,00
5. Rendimentos sujeitos a tributacao exclusiva *70,00 *0,90
6. Rendimentos recebidos acumuladamente *0,00 *0,00 *0,00 *0,00 *0,00 *0,00
7. Informacoes complementares
Plano de saude - IPASGO 11.111.111/1111-11 *20,00
Plano de saude - IPASGO 22.222.222/2222-22 *100,00
8. Responsavel
</pre>`;
  await documentPage.setContent(template);
  const file = { name: 'teste.pdf', mimeType: 'application/pdf', buffer: await documentPage.pdf() };
  // A célula seguinte não pode ser descartada ao interpretar o valor.
  await documentPage.setContent(template.replace('*1.000,00', '*1.000,00    ,01'));
  const fragmented = { ...file, name: 'fragmentado.pdf', buffer: await documentPage.pdf() };
  await documentPage.setContent(template.replace('*1.000,00', '-    *1.000,00'));
  const signed = { ...file, name: 'sinal.pdf', buffer: await documentPage.pdf() };
  await documentPage.close();

  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Remuneração', exact: true }).first().click();
  await page.getByRole('tab', { name: 'Imposto de Renda' }).click();
  await page.getByText('Conferir informes de rendimentos de Goiás', { exact: true }).click();
  const input = page.getByLabel('Selecionar informes');
  const annual = page.getByText(/Ano 2025 · Exercício 2026 · IRRF anual R\$\s*1,00/);
  const error = page.getByText(/Confira os PDFs originais de Goiás/);
  await input.setInputFiles(fragmented);
  await expect(error).toBeVisible();
  await expect(annual).toHaveCount(0);
  const signWarning = page.getByText(/Há um sinal antes de um valor/);
  await input.setInputFiles(signed);
  await expect(signWarning).toBeVisible();
  await expect(annual).toHaveCount(0);
  await input.setInputFiles(file);
  await annual.click();
  await expect(signWarning).toHaveCount(0);
  await expect(error).toHaveCount(0);
  await expect(page.getByText(/quanto você pagou e quanto o patrocinador pagou/)).toBeVisible();
  const pension = annual.locator('..').getByText('Previdência complementar e Fapi', { exact: true }).locator('..');
  await expect(pension).toContainText('45,67');
  await expect(page.getByText(/IPASGO · CNPJ 11\.111\.111\/1111-11 · R\$\s*20,00/)).toBeVisible();
  await expect(page.getByText(/IPASGO · CNPJ 22\.222\.222\/2222-22 · R\$\s*100,00/)).toBeVisible();
  await expect(page.getByText('IPASGO no informe').locator('..')).toContainText('120,00');
  await input.setInputFiles([file, { ...file, name: 'copia.pdf' }]);
  await expect(error).toBeVisible();
  await expect(annual).toHaveCount(0);
  await expect(page.getByText(/quanto você pagou e quanto o patrocinador pagou/)).toHaveCount(0);
});
