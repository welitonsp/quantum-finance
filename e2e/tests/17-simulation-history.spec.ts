import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('Centro usa os meses encerrados do histórico geral, independentemente do mês visível', async ({ page, account }) => {
  await account.seedTransactions([[0, 30000], [-1, 100000], [-2, 10000]].map(([offset, value_cents]) => ({
    description: 'Receita fictícia', type: 'entrada' as const, category: 'Salário',
    value_cents: value_cents!, date: monthDate(1, offset),
  })));
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('searchbox', { name: 'Paleta de Comandos' });
  await expect(search).toBeFocused();
  await search.fill('Simulação Monte Carlo');
  await page.keyboard.press('Enter');

  await expect(search).not.toBeVisible();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Simulação de cenários', exact: true })).toBeVisible();
  const row = main.getByText('Receita Mensal Média', { exact: true }).locator('..');
  await expect(row).toContainText(/R\$\s*550/);
  // O mês do topo não muda esta conta, então o seletor nem aparece.
  await expect(page.getByRole('button', { name: 'Mês anterior', exact: true })).toHaveCount(0);
});
