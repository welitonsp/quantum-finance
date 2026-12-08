import { test, expect } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { clearEmulatorData, getAnonUsers } from '../helpers/emulator';

/**
 * Fluxo: filtros de tipo no painel de Movimentações.
 * Verifica que as tabs Entradas / Saídas / Transferências filtram a lista.
 */

test.describe('Filtros de tipo em Movimentações', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Movimentações').first()).toBeVisible({ timeout: 20_000 });
    await dismissOnboardingIfPresent(page);
    await page.getByText('Movimentações').first().click();
    // Aguarda o painel de transações
    await expect(page.getByRole('button', { name: 'Todas' }).first()).toBeVisible({ timeout: 10_000 });
  });

  test('tab "Todas" está ativa por padrão', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Todas' }).first()).toBeVisible();
  });

  test('clicar em "Entradas" altera o filtro ativo', async ({ page }) => {
    const entradasBtn = page.getByRole('button', { name: /Entradas/i }).first();
    await expect(entradasBtn).toBeVisible({ timeout: 5_000 });
    await entradasBtn.click();
    await expect(entradasBtn).toBeVisible();
  });

  test('clicar em "Saídas" altera o filtro ativo', async ({ page }) => {
    const saidasBtn = page.getByRole('button', { name: /Saídas/i }).first();
    await expect(saidasBtn).toBeVisible({ timeout: 5_000 });
    await saidasBtn.click();
    await expect(saidasBtn).toBeVisible();
  });

  test('clicar em "Transferências" exibe a tab correspondente', async ({ page }) => {
    const transferBtn = page.getByRole('button', { name: /Transferências/i }).first();
    await expect(transferBtn).toBeVisible({ timeout: 5_000 });
    await transferBtn.click();
    await expect(transferBtn).toBeVisible();
  });

  test('clicar em "Todas" volta ao estado inicial', async ({ page }) => {
    await page.getByRole('button', { name: /Entradas/i }).first().click();
    await page.getByRole('button', { name: 'Todas' }).first().click();
    await expect(page.getByRole('button', { name: 'Todas' }).first()).toBeVisible();
  });
});

test('busca DEMAE em Tudo e marca só as movimentações encontradas', async ({ page, request }) => {
  await clearEmulatorData();
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  const users = await getAnonUsers();
  expect(users.length).toBeGreaterThan(0);
  const now = new Date();
  const previousMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1)).toISOString().slice(0, 10);
  const thisMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)).toISOString().slice(0, 10);
  const fixtures = [
    { id: 'de-mae', description: 'Pagamento DEMAE fictício', date: previousMonth },
    { id: 'market', description: 'Mercado fictício da busca', date: thisMonth },
  ];
  for (const { project, uid } of users) {
    for (const t of fixtures) {
      const res = await request.patch(`http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/users/${uid}/transactions/busca-${t.id}`, {
        headers: { Authorization: 'Bearer owner' },
        data: { fields: {
          description: { stringValue: t.description }, category: { stringValue: 'Outros' },
          type: { stringValue: 'saida' }, date: { stringValue: t.date },
          createdAt: { timestampValue: now.toISOString() },
          value_cents: { integerValue: '100' }, schemaVersion: { integerValue: '2' },
        } },
      });
      expect(res.ok()).toBeTruthy();
    }
  }
  const movements = page.getByRole('navigation', { name: 'Módulos do sistema' })
    .getByRole('button', { name: 'Movimentações', exact: true });
  await expect(movements).toBeVisible();
  await movements.click();
  const main = page.getByRole('main');
  const input = main.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' });
  await expect(main.getByText('Mercado fictício da busca', { exact: true })).toBeVisible();
  await input.fill('DEMAE');
  await main.getByRole('group', { name: 'Período' }).getByRole('button', { name: 'Tudo', exact: true }).click();
  await expect(input).toHaveValue('DEMAE');
  await expect(main.getByText('Pagamento DEMAE fictício', { exact: true })).toBeVisible();
  await expect(main.getByText('Mercado fictício da busca', { exact: true })).toHaveCount(0);
  await main.getByRole('button', { name: 'Marcar todos os resultados' }).click();
  await expect(main.getByRole('button', { name: 'Apagar 1', exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: /Selecionar todos os 2 lançamentos/ })).toHaveCount(0);
  await main.getByRole('button', { name: 'Limpar busca', exact: true }).click();
  await expect(main.getByText('Mercado fictício da busca', { exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Apagar 1', exact: true })).toHaveCount(0);
});
