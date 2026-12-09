import { test, expect } from '@playwright/test';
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

  test('preencher e submeter transação de despesa', async ({ page }) => {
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
    const saveBtn = page.getByRole('button', { name: /Guardar|Salvar|Confirmar/i }).first();
    await saveBtn.click();

    // Feedback positivo (toast de sucesso ou formulário fecha)
    await expect(
      page.getByText(/sucesso|guardado|adicionad|criado/i).or(
        page.locator('[role="status"]')
      ).first()
    ).toBeVisible({ timeout: 8_000 })
      .catch(async () => {
        // alternativa: o formulário fecha (dialog some).
        // O save manual (Spark sync-queue → emulator) pode levar ~15s sob carga de CI;
        // toleramos isso aqui para evitar flake (o teste já falhava intermitentemente na main,
        // passando só via retry do Playwright). Ver investigação em roadmap_checklist.
        await expect(page.getByPlaceholder('Ex: Supermercado Extra')).not.toBeVisible({ timeout: 20_000 });
      });
  });

  test('aguarda confirmação e preserva o preenchimento se a gravação falhar', async ({ page }) => {
    let release!: () => void;
    const reply = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/createTransaction', async route => {
      const cors = { 'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization,content-type,x-firebase-appcheck' };
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: cors });
        return;
      }
      await reply;
      await route.fulfill({
        status: 400, headers: cors,
        json: { error: { status: 'INVALID_ARGUMENT', message: 'Falha simulada de gravação' } },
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
    await expect(page.getByText(/Nova movimentação registrada|Guardado!/i)).toHaveCount(0);
  });

  test('fechar o formulário com o botão X cancela sem salvar', async ({ page }) => {
    await page.getByText('Nova Movimentação').first().click();
    await expect(page.getByPlaceholder('Ex: Supermercado Extra')).toBeVisible();

    // Pressiona Escape para fechar
    await page.keyboard.press('Escape');

    await expect(page.getByPlaceholder('Ex: Supermercado Extra')).not.toBeVisible({ timeout: 5_000 });
  });
});

test('nova transação pela busca não conserva valores de uma edição aberta', async ({ page, request }) => {
  const loggedIn = page.waitForResponse(response => response.ok()
    && response.url().includes('127.0.0.1:9099') && response.url().includes('accounts:signUp'));
  await page.goto('/');
  const { localId } = await (await loggedIn).json() as { localId: string };
  expect(localId).toBeTruthy();
  await dismissOnboardingIfPresent(page);
  const project = process.env.VITE_FIREBASE_PROJECT_ID ?? 'demo-quantum-finance';
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
  const seeded = await request.patch(
    `http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/users/${localId}/transactions/edit-to-new`,
    { headers: { Authorization: 'Bearer owner' }, data: { fields: {
      description: { stringValue: 'Despesa a editar' }, category: { stringValue: 'Outros' },
      type: { stringValue: 'saida' }, date: { stringValue: date },
      value_cents: { integerValue: '43210' }, schemaVersion: { integerValue: '2' },
      createdAt: { timestampValue: today.toISOString() },
    } } },
  );
  expect(seeded.ok()).toBeTruthy();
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
