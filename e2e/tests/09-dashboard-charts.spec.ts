import { expect, test } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { getAnonUsers, seedAccounts } from '../helpers/emulator';

for (const theme of ['light', 'dark'] as const) {
  test(`gráficos com valores sintéticos e privacidade no tema ${theme}`, async ({ page, request }, testInfo) => {
    await page.setViewportSize(theme === 'dark' ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    await seedAccounts([{ id: 'chart-demo', name: 'Conta fictícia do gráfico' }]);
    const users = await getAnonUsers();
    expect(users.length).toBeGreaterThan(0);
    const now = new Date().toISOString();
    const date = now.slice(0, 10);
    for (const { project, uid } of users) {
      for (const { type, cents } of [{ type: 'entrada', cents: 126007 }, { type: 'saida', cents: 31042 }]) {
        const response = await request.patch(`http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/users/${uid}/transactions/chart-fixture-${type}`, {
          headers: { Authorization: 'Bearer owner' },
          data: {
            fields: {
              title: { stringValue: 'Movimentação fictícia P5' },
              description: { stringValue: 'Movimentação fictícia P5' },
              accountId: { stringValue: 'chart-demo' },
              date: { stringValue: date },
              createdAt: { timestampValue: now },
              type: { stringValue: type },
              category: { stringValue: 'Alimentação fictícia' },
              value_cents: { integerValue: String(cents) },
              schemaVersion: { integerValue: '2' },
            },
          },
        });
        expect(response.ok()).toBeTruthy();
      }
    }

    await page.reload();
    await dismissOnboardingIfPresent(page);
    await page.getByRole('button', { name: 'Expandir Análises & Projeções' }).click();
    const trends = page.locator('figure').filter({ has: page.getByRole('heading', { name: 'Evolução do período' }) });
    const categories = page.locator('figure').filter({ has: page.getByRole('heading', { name: 'Despesas por categoria' }) });
    await expect(trends.locator('svg.recharts-surface')).toBeVisible({ timeout: 15_000 });
    await expect(categories.locator('svg.recharts-surface')).toBeVisible();
    await trends.getByText('Ver valores por dia').click();
    const table = trends.getByRole('table', { name: 'Receitas e despesas por dia' });
    await expect(table).toContainText(/1\.260,07/);
    await expect(table).toContainText(/310,42/);
    const list = categories.getByRole('list', { name: 'Valores por categoria' });
    await expect(list).toContainText('Alimentação fictícia');
    await expect(list).toContainText(/310,42/);
    for (const figure of [trends, categories]) {
      const box = await figure.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
      await testInfo.attach(await figure.getByRole('heading').innerText(), {
        body: await figure.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      });
    }

    await page.getByRole('banner').getByRole('button', { name: 'Ativar modo privacidade', exact: true }).click();
    await expect(page.getByText('Gráficos ocultos no modo privacidade.')).toBeVisible();
    await expect(trends).toHaveCount(0);
    await expect(categories).toHaveCount(0);
  });
}
