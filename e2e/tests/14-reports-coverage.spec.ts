import { test, expect } from '@playwright/test';
import { clearEmulatorData, getAnonUsers } from '../helpers/emulator';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('Análises inclui outros meses e não renderiza gráficos no modo privacidade', async ({ page, request }, testInfo) => {
  await clearEmulatorData();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  const users = await getAnonUsers();
  expect(users.length).toBeGreaterThan(0);
  const now = new Date();
  const previous = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 40);
  const date = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}-${String(previous.getDate()).padStart(2, '0')}`;
  for (const { project, uid } of users) {
    for (const [id, category, amount] of [
      ['reports-a', 'Mercado fictício anterior', '7500'],
      ['reports-b', 'Lazer fictício anterior', '2500'],
    ]) {
      const url = `http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/users/${uid}/transactions/${id}`;
      const res = await request.patch(url, {
        headers: { Authorization: 'Bearer owner' },
        data: { fields: {
          description: { stringValue: category! }, type: { stringValue: 'saida' }, category: { stringValue: category! },
          value_cents: { integerValue: amount! }, schemaVersion: { integerValue: '2' },
          date: { stringValue: date }, createdAt: { timestampValue: now.toISOString() },
        } },
      });
      expect(res.ok()).toBeTruthy();
    }
  }
  await page.reload();
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Análises', exact: true }).click();
  const reports = page.getByRole('tabpanel', { name: 'Análise Pareto (80/20)' });
  await expect(reports.getByText('Sem dados para este filtro')).toBeVisible();
  await reports.getByLabel('Período das despesas').selectOption('90d');
  await expect(reports.getByText('#1 Mercado fictício anterior', { exact: true })).toBeVisible();

  const main = page.getByRole('main');
  await expect(reports.getByText('75% do total')).toBeVisible();
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => reports.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await testInfo.attach(`despesas-${width}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Ativar modo privacidade', exact: true }).click();
  await expect(main.getByText(/Dados ocultos pelo modo privacidade/)).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Análises', exact: true })).toBeVisible();
  await expect(main.getByRole('tabpanel', { includeHidden: true })).toHaveCount(0);
  await expect(main.getByText(/Mercado fictício anterior|75,00/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Desativar modo privacidade', exact: true }).click();
  await reports.getByLabel('Período das despesas').selectOption('90d');
  await expect(reports.getByText('#1 Mercado fictício anterior', { exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Tendências' }).click();
  await expect(main.getByRole('heading', { name: 'Evolução estimada dos saldos (6 meses)' })).toBeVisible();
  await page.getByRole('button', { name: 'Ativar modo privacidade', exact: true }).click();
  await expect(main.getByRole('tabpanel', { includeHidden: true })).toHaveCount(0);
  await expect(main.getByText(/Evolução estimada dos saldos/)).toHaveCount(0);
});
