import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { syntheticStatementPdf } from '../fixtures/syntheticStatementPdf';

test('PDF fictício passa pelo leitor real e não grava ao conferir ou cancelar', async ({ page, account }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await expect(page.getByText('Saldo em Caixa').first()).toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Importar arquivo de extrato', exact: true }).first().click();

  const dialog = page.getByRole('dialog', { name: 'Importar extrato' });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'fatura-ficticia.pdf', mimeType: 'application/pdf', buffer: syntheticStatementPdf(),
  });
  await dialog.getByRole('button', { name: 'Conferir extrato', exact: true }).click();
  const reconcile = page.getByRole('dialog', { name: 'Reconciliação' });
  await reconcile.getByRole('button', { name: 'Aprovar todas (2 restantes)', exact: true }).click();
  await reconcile.getByRole('button', { name: 'Salvar 2 transações no Cofre', exact: true }).click();

  const purchase = dialog.getByRole('row').filter({ hasText: 'Mercado ficticio' });
  await expect(purchase.getByRole('cell', { name: '2026-12-29', exact: true })).toBeVisible();
  await expect(purchase.getByRole('cell', { name: /^-R\$\s*1\.234,56$/ })).toBeVisible();
  const refund = dialog.getByRole('row').filter({ hasText: 'Estorno ficticio' });
  await expect(refund.getByRole('cell', { name: '2027-01-03', exact: true })).toBeVisible();
  await expect(refund.getByRole('cell', { name: /^\+R\$\s*7,04$/ })).toBeVisible();
  await expect(dialog.getByText('Data invalida', { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Importar 2 transações', exact: true })).toBeEnabled();
  expect(await account.countTransactions()).toBe(0);

  await dialog.getByRole('button', { name: 'Fechar diálogo de importação', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await account.countTransactions()).toBe(0);
});
