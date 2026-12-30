import { expect, test } from '../helpers/app';
import { annualFixture } from '../helpers/annualFixture';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

// Os dois documentos são sintéticos. Há um centavo de diferença apenas no quadro 4.3.
test('Goiás · compara a ficha e o informe sem somar a AC4 à renda tributável', async ({ page, context }) => {
  const generator = await context.newPage();
  await generator.setContent(`<pre style="font:12px monospace">
Exercicio de 2027 | Ano-calendario de 2026
1. Fonte pagadora 00.000.000/0000-00
2. Pessoa fisica beneficiaria 000.000.000-00
3. Rendimentos tributaveis *96.000,00 *0,00 *0,00 *0,00 *10.800,00
4. Rendimentos isentos *0,00 *0,00
3. Diarias e ajudas de custo *100,01
*0,00 *0,00 *0,00 *0,00 *0,00 *0,00
5. Rendimentos sujeitos a tributacao exclusiva *0,00 *0,00
6. Rendimentos recebidos acumuladamente *0,00 *0,00 *0,00 *0,00 *0,00 *0,00
7. Informacoes complementares IPASGO consulte o Portal do Beneficiario
8. Responsavel
</pre>`);
  const report = await generator.pdf();
  await generator.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/ir');
  await dismissOnboardingIfPresent(page);
  await page.getByLabel('Importar ficha anual do RHNet em PDF').setInputFiles({
    name: 'ficha.pdf', mimeType: 'application/pdf', buffer: annualFixture(false, false, true, 'goias'),
  });
  await page.getByRole('button', { name: 'Analisar pelo modelo de Goiás' }).click();
  await expect(page.getByText(/já está incluída nesse valor/)).toBeVisible();
  await page.getByRole('button', { name: 'Aplicar ficha à simulação' }).click();
  const taxable = page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)');
  await expect(taxable).toHaveValue('96.000,00');
  await page.getByRole('button', { name: 'Comparar ficha com o informe de Goiás' }).click();
  await page.getByLabel('Selecionar informes').setInputFiles({ name: 'informe.pdf', mimeType: 'application/pdf', buffer: report });
  await page.getByText(/Ano 2026 · Exercício 2027 · IRRF anual/).click();
  const confirmation = page.getByRole('checkbox', { name: /mesmo titular e da mesma fonte/ });
  const feedback = page.getByText(/Ficha original e informe de Goiás/);
  await expect(feedback).toHaveCount(0);
  await confirmation.check();
  await expect(feedback).toContainText('1 diferença · 1 item sem comparação');
  await expect(page.getByText(/Diferença de R\$\s*0,01/)).toBeVisible();
  await expect(page.getByText(/IPASGO pendente/)).toBeVisible();
  await expect(taxable).toHaveValue('96.000,00');
  await confirmation.uncheck();
  await expect(feedback).toHaveCount(0);
});
