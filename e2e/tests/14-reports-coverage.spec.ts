import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('Análises inclui outros meses e esconde só os valores', async ({ page, account }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const previous = new Date();
  previous.setDate(previous.getDate() - 40);
  const date = previous.toLocaleDateString('sv-SE');
  await account.seedTransactions([
    { description: 'Mercado fictício anterior', category: 'Mercado fictício anterior', value_cents: 7500, date },
    { description: 'Lazer fictício anterior', category: 'Lazer fictício anterior', value_cents: 2500, date },
  ]);
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Análises', exact: true }).click();
  const reports = page.getByRole('tabpanel', { name: 'Análise Pareto (80/20)' });
  await expect(reports.getByText('Sem dados para este filtro')).toBeVisible();
  await reports.getByLabel('Período das despesas').selectOption('90d');
  await expect(reports.getByText('#1 Mercado fictício anterior', { exact: true })).toBeVisible();

  const main = page.getByRole('main');
  await page.getByRole('button', { name: 'Esconder valores', exact: true }).click();
  // A tela não recarrega: o período escolhido continua valendo.
  await expect(reports.getByLabel('Período das despesas')).toHaveValue('90d');
  await expect(reports.getByText('#1 Mercado fictício anterior', { exact: true })).toBeVisible();
  await expect(main).not.toContainText('75,00');

  await page.getByRole('button', { name: 'Mostrar valores', exact: true }).click();
  await expect(reports.getByText('#1 Mercado fictício anterior', { exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Tendências' }).click();
  await expect(main.getByRole('heading', { name: 'Evolução estimada dos saldos (6 meses)' })).toBeVisible();
  await page.getByRole('button', { name: 'Esconder valores', exact: true }).click();
  await expect(main.getByRole('heading', { name: 'Evolução estimada dos saldos (6 meses)' })).toBeVisible();
  await expect(main).not.toContainText(/R\$\s*-?\d/);
});
