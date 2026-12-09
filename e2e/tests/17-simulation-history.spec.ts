import { test, expect } from '@playwright/test';
import { clearEmulatorData, getAnonUsers } from '../helpers/emulator';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('Centro usa os meses encerrados do histórico geral, independentemente do mês visível', async ({ page, request }) => {
  await clearEmulatorData();
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  const users = await getAnonUsers();
  expect(users.length).toBeGreaterThan(0);
  const now = new Date();
  const month = (offset: number) => {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  };
  for (const { project, uid } of users) {
    for (const row of [
      { id: 'simulation-current', amount: '30000', date: month(0) },
      { id: 'simulation-previous', amount: '100000', date: month(-1) },
      { id: 'simulation-older', amount: '10000', date: month(-2) },
    ]) {
      const url = `http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/users/${uid}/transactions/${row.id}`;
      const res = await request.patch(url, {
        headers: { Authorization: 'Bearer owner' },
        data: { fields: {
          description: { stringValue: 'Receita fictícia' }, type: { stringValue: 'entrada' },
          category: { stringValue: 'Salário' }, value_cents: { integerValue: row.amount },
          schemaVersion: { integerValue: '2' }, date: { stringValue: row.date },
          createdAt: { timestampValue: now.toISOString() },
        } },
      });
      expect(res.ok()).toBeTruthy();
    }
  }
  await page.reload();
  await dismissOnboardingIfPresent(page);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('searchbox', { name: 'Paleta de Comandos' });
  await expect(search).toBeFocused();
  await search.fill('Simulação Monte Carlo');
  await page.keyboard.press('Enter');

  await expect(search).not.toBeVisible();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Centro de Simulação', exact: true })).toBeVisible();
  const row = main.getByText('Receita Mensal Média', { exact: true }).locator('..');
  await expect(row).toContainText(/R\$\s*550/);
  await page.getByRole('button', { name: 'Mês anterior', exact: true }).click();
  await expect(row).toContainText(/R\$\s*550/);
});
