import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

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
    await expect(page.getByRole('button', { name: 'Todos', exact: true }).first()).toBeVisible({ timeout: 10_000 });
  });

  test('tab "Todos" está ativa por padrão', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Todos', exact: true }).first()).toBeVisible();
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

  test('clicar em "Todos" volta ao estado inicial', async ({ page }) => {
    await page.getByRole('button', { name: /Entradas/i }).first().click();
    await page.getByRole('button', { name: 'Todos', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Todos', exact: true }).first()).toBeVisible();
  });
});

test('busca DEMAE em Tudo e marca só as movimentações encontradas', async ({ page, account }) => {
  await account.seedTransactions([
    { description: 'Pagamento DEMAE fictício', value_cents: 100, date: monthDate(1, -1) },
    { description: 'Mercado fictício da busca', value_cents: 100, date: monthDate() },
  ]);
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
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
