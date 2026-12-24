import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

// Valores fictícios. Vetores A26-16 e A25-02 de docs/tax/TEST-VECTORS.md.
test('IR · soma duas fontes pagadoras e troca as regras pelo ano escolhido', async ({ page }) => {
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Remuneração', exact: true }).first().click();
  await page.getByRole('tab', { name: 'Imposto de Renda' }).click();

  const main = page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)');
  await main.fill('48.000,00');
  await page.getByRole('button', { name: 'Adicionar outra fonte pagadora' }).click();
  await expect(page.getByLabel('Nome da fonte (opcional)')).toBeFocused();
  await page.getByLabel('Rendimentos tributáveis (sem o 13º)', { exact: true }).fill('48.000,00');
  await expect(page.getByText('Imposto a pagar estimado', { exact: true }).locator('..')).toContainText('10.644,34');

  const year = page.getByLabel('Ano dos rendimentos');
  await year.selectOption('2025');
  await expect(main).toHaveValue('');
  await main.fill('60.000,00');
  await expect(page.getByText('Imposto a pagar estimado', { exact: true }).locator('..')).toContainText('2.745,03');

  await year.selectOption('2027');
  await main.fill('60.000,00');
  await expect(page.getByRole('alert').filter({ hasText: 'ainda não publicou a tabela' })).toBeVisible();
  await expect(page.getByText('Imposto devido no ano')).toHaveCount(0);
});
