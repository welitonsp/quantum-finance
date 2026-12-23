import { expect, test } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { getAnonUsers, seedAccounts } from '../helpers/emulator';

for (const theme of ['light', 'dark'] as const) {
  test(`gráficos excluem transferências e principal de investimentos no tema ${theme}`, async ({ page, request }, testInfo) => {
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
      for (const [id, type, cents, description, category, invoiceMonth] of [
        ['renda', 'entrada', 126007, 'Renda fictícia', 'Renda fictícia', ''],
        ['despesa', 'saida', 31042, 'Gasto fictício', 'Alimentação fictícia', ''],
        ['aporte', 'saida', 50000, 'Aplicação CDB', 'Investimento', ''],
        ['resgate', 'entrada', 35000, 'Resgate CDB', 'Investimento', ''],
        ['transferencia', 'transferencia', 20000, 'Transferência interna', 'Transferência fictícia', ''],
        ['fatura', 'saida', 10000, 'Liquidação de fatura', 'Fatura fictícia', date.slice(0, 7)],
      ] as const) {
        const response = await request.patch(`http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/users/${uid}/transactions/chart-fixture-${id}`, {
          headers: { Authorization: 'Bearer owner' },
          data: {
            fields: {
              title: { stringValue: 'Movimentação fictícia P5' },
              description: { stringValue: description },
              accountId: { stringValue: 'chart-demo' },
              date: { stringValue: date },
              createdAt: { timestampValue: now },
              type: { stringValue: type },
              category: { stringValue: category },
              ...(invoiceMonth ? { paidInvoiceMonth: { stringValue: invoiceMonth } } : {}),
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
    await page.getByRole('tab', { name: 'Projeções', exact: true }).click();
    await page.getByRole('button', { name: 'Evolução', exact: true }).click();
    const monthly = page.getByRole('region', { name: 'Indicadores do mês' });
    await expect(monthly.getByText('Resultado do mês', { exact: true })).toBeVisible();
    await expect(monthly).toContainText(/1\.260,07/);
    await expect(monthly).toContainText(/310,42/);
    await expect(monthly).toContainText(/949,65/);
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
    await expect(list.getByRole('listitem')).toHaveCount(1);
    for (const figure of [trends, categories]) {
      const box = await figure.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
      await testInfo.attach(await figure.getByRole('heading').innerText(), {
        body: await figure.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      });
    }

    // H0.1: com a privacidade ligada, a Home não monta gráficos, indicadores nem valores.
    await page.getByRole('banner').getByRole('button', { name: 'Ativar modo privacidade', exact: true }).click();
    const main = page.getByRole('main');
    await expect(main.getByText(/Dados ocultos pelo modo privacidade/)).toBeVisible();
    await expect(trends).toHaveCount(0);
    await expect(categories).toHaveCount(0);
    await expect(monthly).toHaveCount(0);
    await expect(main).not.toContainText(/1\.260,07|310,42|949,65/);

    // Navegação de mês conferida com a privacidade desligada (a página continua a mesma).
    await page.getByRole('banner').getByRole('button', { name: 'Desativar modo privacidade', exact: true }).click();
    await page.getByRole('tab', { name: 'Projeções', exact: true }).click();
    await page.getByRole('button', { name: 'Evolução', exact: true }).click();
    await page.getByRole('banner').getByRole('button', { name: 'Mês anterior' }).click();
    await expect(monthly.getByText('Resultado do mês', { exact: true })).toBeVisible();
    await expect(monthly.getByText('Resultado projetado (fim do mês)', { exact: true })).toHaveCount(0);
  });
}
