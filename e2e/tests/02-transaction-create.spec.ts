import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

/**
 * Fluxo: criação manual de transação.
 * Verifica abertura do formulário, preenchimento e feedback de sucesso.
 */

test.describe('Criação manual de transação', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    // Aguarda dashboard carregar
    await expect(page.getByText('Dashboard').or(page.getByText('Nova Movimentação')).first())
      .toBeVisible({ timeout: 20_000 });
    await dismissOnboardingIfPresent(page);
  });

  test('botão "Nova Movimentação" abre o formulário', async ({ page }) => {
    // Botão pode estar no dashboard ou no header
    const btn = page.getByText('Nova Movimentação').first();
    await expect(btn).toBeVisible({ timeout: 10_000 });
    await btn.click();

    // Formulário abre — campo de descrição deve aparecer
    await expect(page.getByPlaceholder('Ex: Supermercado Extra')).toBeVisible({ timeout: 5_000 });
  });

  test('busca de comandos abre o formulário sem trocar de tela', async ({ page }) => {
    const nav = page.getByRole('navigation', { name: 'Módulos do sistema' });
    await nav.getByRole('button', { name: 'Movimentações', exact: true }).click();
    await page.keyboard.press('Control+k');
    const search = page.getByRole('searchbox', { name: 'Paleta de Comandos' });
    await expect(search).toBeFocused();
    await search.fill('Nova Transação');
    await page.keyboard.press('Enter');
    await expect(page.getByPlaceholder('Ex: Supermercado Extra')).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Movimentações', exact: true })).toHaveAttribute('aria-selected', 'true');
  });

  test('formulário tem campos obrigatórios visíveis', async ({ page }) => {
    await page.getByText('Nova Movimentação').first().click();

    await expect(page.getByPlaceholder('Ex: Supermercado Extra')).toBeVisible();
    await expect(page.getByPlaceholder('0,00').first()).toBeVisible();
    await expect(page.locator('input[name="date"]').first()).toBeVisible();
  });

  test('preencher e submeter transação de despesa', async ({ page, account }) => {
    await page.getByText('Nova Movimentação').first().click();

    // Tipo: Saída (clica na tab Saída se existir)
    const saidaBtn = page.getByRole('button', { name: /Saída|saida/i }).first();
    if (await saidaBtn.isVisible()) await saidaBtn.click();

    // Preenche descrição
    await page.getByPlaceholder('Ex: Supermercado Extra').fill('Supermercado E2E');

    // Preenche valor
    await page.getByPlaceholder('0,00').first().fill('150,00');

    // Data — usa a data de hoje (já pré-preenchida) ou define uma
    const dateInput = page.locator('input[name="date"]').first();
    if (!(await dateInput.inputValue())) {
      await dateInput.fill('2026-06-01');
    }

    // Submete
    const saveBtn = page.getByRole('button', { name: /^Salvar/ }).first();
    await saveBtn.click();

    // O formulário só fecha depois da gravação; o banco confirma o valor em centavos.
    await expect(page.getByPlaceholder('Ex: Supermercado Extra')).not.toBeVisible({ timeout: 15_000 });
    const saved = await account.rows('transactions');
    expect(saved.map(row => [row.description, row.value_cents, row.type])).toEqual([['Supermercado E2E', 15000, 'saida']]);
  });

  test('aguarda confirmação e preserva o preenchimento se a gravação falhar', async ({ page }) => {
    let release!: () => void;
    const reply = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/rest/v1/transactions*', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      await reply;
      return route.fulfill({
        status: 400, headers: { 'Access-Control-Allow-Origin': '*' },
        json: { code: '23514', message: 'Falha simulada de gravação' },
      });
    });
    await page.getByText('Nova Movimentação').first().click();
    const description = page.getByPlaceholder('Ex: Supermercado Extra');
    await description.fill('Despesa com envio interrompido');
    await page.getByPlaceholder('0,00').first().fill('17,25');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    try {
      await expect(page.getByText(/Aguardando confirmação/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Salvando...', exact: true })).toBeDisabled();
    } finally {
      release();
    }
    await expect(page.getByRole('alert').filter({ hasText: /não|inválid|erro|falha/i }).first()).toBeVisible();
    await expect(description).toHaveValue('Despesa com envio interrompido');
    await expect(page.getByRole('button', { name: 'Salvar', exact: true })).toBeEnabled();
    await expect(page.getByText(/Nova movimentação registrada|Salvo!/i)).toHaveCount(0);
  });

  test('fechar o formulário com o botão X cancela sem salvar', async ({ page }) => {
    await page.getByText('Nova Movimentação').first().click();
    await expect(page.getByPlaceholder('Ex: Supermercado Extra')).toBeVisible();

    // Pressiona Escape para fechar
    await page.keyboard.press('Escape');

    await expect(page.getByPlaceholder('Ex: Supermercado Extra')).not.toBeVisible({ timeout: 5_000 });
  });
});

test('nova transação pela busca não conserva valores de uma edição aberta', async ({ page, account }) => {
  await account.seedTransactions([{ description: 'Despesa a editar', value_cents: 43210, date: monthDate() }]);
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' })
    .getByRole('button', { name: 'Movimentações', exact: true }).click();
  await page.getByRole('button', { name: 'Editar movimentação Despesa a editar' }).click();
  const description = page.getByPlaceholder('Ex: Supermercado Extra');
  await expect(description).toHaveValue('Despesa a editar');
  await page.keyboard.press('Control+k');
  const search = page.getByRole('searchbox', { name: 'Paleta de Comandos' });
  await expect(search).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(search).not.toBeVisible();
  await expect(description).toHaveValue('Despesa a editar');
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  await search.fill('Nova Transação');
  await page.keyboard.press('Enter');
  await expect(description).toBeFocused();
  await expect(description).toHaveValue('');
  await expect(page.getByPlaceholder('0,00').first()).toHaveValue('');
});
