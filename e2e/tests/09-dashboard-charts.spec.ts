import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

for (const theme of ['light', 'dark'] as const) {
  test(`gráficos excluem transferências e principal de investimentos no tema ${theme}`, async ({ page, account }, testInfo) => {
    await page.setViewportSize(theme === 'dark' ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    const date = new Date().toLocaleDateString('sv-SE');
    const accountId = await account.seedAccount('Conta fictícia do gráfico');
    await account.seedTransactions(([
      ['entrada', 126007, 'Renda fictícia', 'Renda fictícia'],
      ['saida', 31042, 'Gasto fictício', 'Alimentação fictícia'],
      ['saida', 50000, 'Aplicação CDB', 'Investimento'],
      ['entrada', 35000, 'Resgate CDB', 'Investimento'],
      ['transferencia', 20000, 'Transferência interna', 'Transferência fictícia'],
      ['saida', 10000, 'Liquidação de fatura', 'Fatura fictícia', date.slice(0, 7)],
    ] as const).map(([type, value_cents, description, category, invoiceMonth]) => ({
      type, value_cents, description, category, date, account_id: accountId,
      ...(invoiceMonth ? { paid_invoice_month: invoiceMonth } : {}),
    })));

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
    // O gráfico abre por grupo; a troca mostra as mesmas despesas por categoria.
    const groups = page.locator('figure').filter({ has: page.getByRole('heading', { name: 'Despesas por grupo' }) });
    const categories = page.locator('figure').filter({ has: page.getByRole('heading', { name: 'Despesas por categoria' }) });
    await expect(trends.locator('svg.recharts-surface')).toBeVisible({ timeout: 15_000 });
    await expect(groups.locator('svg.recharts-surface')).toBeVisible();
    await expect(groups.getByRole('list', { name: 'Valores por grupo' })).toContainText(/310,42/);
    await groups.getByRole('button', { name: 'Categorias', exact: true }).click();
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

    // H0.1c: a tela continua aberta, com os gráficos, e só os valores somem.
    await page.getByRole('banner').getByRole('button', { name: 'Esconder valores', exact: true }).click();
    const main = page.getByRole('main');
    await expect(main).toContainText('R$ ••••');
    await expect(main).not.toContainText(/1\.260,07|310,42|949,65/);

    // Navegação de mês conferida com a privacidade desligada (a página continua a mesma).
    await page.getByRole('banner').getByRole('button', { name: 'Mostrar valores', exact: true }).click();
    await page.getByRole('tab', { name: 'Projeções', exact: true }).click();
    await page.getByRole('button', { name: 'Evolução', exact: true }).click();
    await page.getByRole('banner').getByRole('button', { name: 'Mês anterior' }).click();
    await expect(monthly.getByText('Resultado do mês', { exact: true })).toBeVisible();
    await expect(monthly.getByText('Resultado projetado (fim do mês)', { exact: true })).toHaveCount(0);
  });
}
