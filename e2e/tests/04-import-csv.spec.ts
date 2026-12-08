import { test, expect } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { clearEmulatorData, countAgentTransactions } from '../helpers/emulator';

/**
 * Fluxo: importação de arquivo CSV via modal "Ingestão Quântica".
 * O botão de importação fica no Header e está visível no Dashboard (xl+).
 * O processamento real do CSV é coberto por testes unitários (ImportButton.test.tsx).
 */

test.describe('Importação CSV', () => {
  test.beforeEach(async ({ page }) => {
    // O ImportButton está no Header, visível na página inicial do dashboard.
    await page.goto('/');
    await expect(page.getByText('Saldo em Caixa').first())
      .toBeVisible({ timeout: 20_000 });
    await dismissOnboardingIfPresent(page);
  });

  test('botão de importação está visível no Header', async ({ page }) => {
    const importBtn = page.getByRole('button', { name: 'Importar arquivo de extrato' }).first();
    await expect(importBtn).toBeVisible({ timeout: 10_000 });
  });

  test('clicar no botão de importação abre o modal Ingestão Quântica', async ({ page }) => {
    const importBtn = page.getByRole('button', { name: 'Importar arquivo de extrato' }).first();
    await expect(importBtn).toBeVisible({ timeout: 10_000 });
    await importBtn.click();

    // Modal com título "Ingestão Quântica" deve aparecer.
    await expect(page.getByRole('dialog', { name: 'Ingestão Quântica' }).first())
      .toBeVisible({ timeout: 10_000 });
  });

  test('modal de importação contém input de arquivo', async ({ page }) => {
    const importBtn = page.getByRole('button', { name: 'Importar arquivo de extrato' }).first();
    await expect(importBtn).toBeVisible({ timeout: 10_000 });
    await importBtn.click();

    const dialog = page.getByRole('dialog', { name: 'Ingestão Quântica' }).first();
    await expect(dialog).toBeVisible({ timeout: 10_000 });

    // Input de arquivo deve estar presente dentro do dialog
    await expect(dialog.locator('input[type="file"]').first()).toBeAttached({ timeout: 5_000 });
  });
});

test('no celular, recusa OFX misto e não duplica o CSV reimportado', async ({ page }) => {
  test.setTimeout(60_000);
  await clearEmulatorData();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('button', { name: 'Movimentações', exact: true }).click();
  const main = page.getByRole('main');
  const start = main.getByRole('region', { name: 'Conferência mensal' })
    .getByRole('button', { name: 'Importar arquivo de extrato', exact: true });
  const importDialog = page.getByRole('dialog', { name: 'Ingestão Quântica' });
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const statement = {
    name: 'extrato-ficticio.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`date,description,amount\n${date},Supermercado ficticio conferencia,-17.25\n`),
  };

  const ofxSection = (account: string, amount: string) => `
    <STMTRS><BANKACCTFROM><ACCTID>${account}</BANKACCTFROM>
      <BANKTRANLIST><STMTTRN><DTPOSTED>20261201<TRNAMT>${amount}
      <FITID>REUTILIZADO<MEMO>Movimento sintético</STMTTRN></BANKTRANLIST>
    </STMTRS>`;
  await start.click();
  await importDialog.locator('input[type="file"]').setInputFiles({
    name: 'duas-contas-ficticias.ofx',
    mimeType: 'application/x-ofx',
    buffer: Buffer.from(`OFXHEADER:100
<OFX>${ofxSection('A-TESTE', '-2.00')}${ofxSection('B-TESTE', '-3.00')}</OFX>`),
  });
  await expect(importDialog.getByRole('alert')).toContainText('Exporte um arquivo separado por conta');
  await expect(importDialog.getByLabel('Conta do extrato')).toHaveCount(0);
  expect(await countAgentTransactions()).toBe(0);
  await importDialog.getByRole('button', { name: 'Tentar Novamente' }).click();
  await importDialog.locator('input[type="file"]').setInputFiles(statement);
  await importDialog.getByRole('button', { name: 'Conferir extrato' }).click();
  const reconcile = page.getByRole('dialog', { name: 'Reconciliação' });
  await reconcile.getByRole('button', { name: /^Aprovar/ }).click();
  await reconcile.getByRole('button', { name: /Salvar 1 transa/ }).click();
  await importDialog.getByRole('button', { name: 'Importar 1 transação' }).click();
  await expect(importDialog.getByText('Ingestão Concluída', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(importDialog).toHaveCount(0);
  const summary = main.getByRole('region', { name: 'Resumo do período' });
  await expect(summary.getByText('1 lançamento', { exact: true })).toBeVisible();
  await expect(summary.getByText(/17,25/).first()).toBeVisible();
  await expect.poll(countAgentTransactions).toBe(1);

  await start.click();
  await importDialog.locator('input[type="file"]').setInputFiles(statement);
  await importDialog.getByRole('button', { name: 'Conferir extrato' }).click();
  await expect(importDialog.getByRole('region', { name: 'Possíveis duplicatas para revisão' })).toContainText('1 linha para revisar');
  await expect(importDialog.getByRole('button', { name: /^Importar [1-9]/ })).toHaveCount(0);
  await importDialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(importDialog).toHaveCount(0);
  await expect(summary.getByText('1 lançamento', { exact: true })).toBeVisible();
  await expect(summary.getByText(/17,25/).first()).toBeVisible();
  expect(await countAgentTransactions()).toBe(1);
});

test('confirma duas compras iguais sem FITID e separa extrato sobreposto sem gravar', async ({ page }) => {
  test.setTimeout(60_000);
  await clearEmulatorData();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Navegação principal' })
    .getByRole('button', { name: 'Movimentações', exact: true }).click();
  const start = page.getByRole('main').getByRole('region', { name: 'Conferência mensal' })
    .getByRole('button', { name: 'Importar arquivo de extrato', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Ingestão Quântica' });
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const line = `${date},Supermercado ficticio repetido,-12.50`;
  const statement = {
    name: 'compras-iguais.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`date,description,amount\n${line}\n${line}\n`),
  };
  const openReview = async (file = statement) => {
    await start.click();
    await dialog.locator('input[type="file"]').setInputFiles(file);
    await dialog.getByRole('button', { name: 'Conferir extrato' }).click();
  };
  await openReview();
  await expect(dialog.getByRole('note')).toContainText('linhas iguais sem identificador');
  await expect(dialog.getByRole('button', { name: 'Importar 1 transação' })).toBeEnabled();
  await dialog.getByRole('button', { name: /Selecionar transação.*linha igual 2/ }).click();
  await dialog.getByRole('button', { name: 'Importar 2 transações' }).click();
  await expect(dialog.getByText('Ingestão Concluída', { exact: true })).toBeVisible();
  await expect.poll(countAgentTransactions).toBe(2);
  await expect(dialog).toHaveCount(0);

  await openReview({
    ...statement, name: 'periodo-sobreposto.csv',
    buffer: Buffer.from(`date,description,amount\n${line}\n`),
  });
  await expect(dialog.getByRole('region', { name: 'Possíveis duplicatas para revisão' })).toContainText('1 linha para revisar');
  await expect(dialog.getByRole('button', { name: /^Importar [1-9]/ })).toHaveCount(0);
  expect(await countAgentTransactions()).toBe(2);
});
