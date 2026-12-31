// Conciliar grava no lançamento que já existia, e trocar o mês descarta a seleção. Dados fictícios.
import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('duas compras iguais: uma concilia com a lançada à mão e a outra entra como nova', async ({ page, account }) => {
  test.setTimeout(60_000);
  const bank = await account.seedAccount('Banco Modelo');
  await account.seedTransactions([
    { description: 'CAFE LANCADO A MAO', value_cents: 5_000, date: monthDate(1), account_id: bank },
    { description: 'ENTRADA DO MESMO VALOR', value_cents: 5_000, date: monthDate(1), type: 'entrada', account_id: bank },
  ]);
  await page.goto('/#/history');
  await dismissOnboardingIfPresent(page);
  const main = page.getByRole('main');
  await expect(main.getByText('CAFE LANCADO A MAO')).toBeVisible();
  await main.getByRole('button', { name: 'Importar arquivo de extrato' }).click();
  const dialog = page.getByRole('dialog', { name: 'Importar extrato' });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'extrato-ficticio.csv', mimeType: 'text/csv',
    buffer: Buffer.from(`date,description,amount\n${monthDate(1)},PADARIA UM,-50.00\n${monthDate(1)},PADARIA DOIS,-50.00\n`),
  });
  await dialog.getByLabel('Onde lançar').selectOption(bank);
  await dialog.getByRole('button', { name: 'Conferir extrato' }).click();

  const reconcile = page.getByRole('dialog', { name: 'Reconciliação' });
  await expect(reconcile.getByText('CAFE LANCADO A MAO')).toBeVisible();
  await expect(reconcile.getByText('ENTRADA DO MESMO VALOR')).toHaveCount(0);
  await reconcile.getByRole('button', { name: /Conciliar/ }).click();
  await expect(reconcile.getByText('PADARIA DOIS', { exact: true })).toBeVisible();
  await expect(reconcile.getByText(/Sem correspondência provável/)).toBeVisible();
  await reconcile.getByRole('button', { name: /^Aprovar/ }).click();
  await reconcile.getByRole('button', { name: /Salvar 2 transa/ }).click();
  await dialog.getByRole('button', { name: /^Importar 2/ }).click();
  await expect(dialog.getByText('Ingestão Concluída', { exact: true })).toBeVisible({ timeout: 15_000 });

  const rows = await account.rows('transactions');
  expect(rows.map(r => `${r.description}: ${r.reconciliation_status ?? '-'}`).sort()).toEqual([
    'CAFE LANCADO A MAO: reconciled', 'ENTRADA DO MESMO VALOR: -', 'PADARIA DOIS: -',
  ]);
});

test('trocar o mês descarta a seleção e nada fora da tela é excluído', async ({ page, account }) => {
  await account.seedTransactions([
    { description: 'COMPRA DESTE MES', value_cents: 100, date: monthDate(1) },
    { description: 'COMPRA DO MES PASSADO', value_cents: 200, date: monthDate(1, -1) },
  ]);
  await page.goto('/#/history');
  await dismissOnboardingIfPresent(page);
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Selecionar movimentação COMPRA DESTE MES' }).click();
  await expect(main.getByRole('button', { name: 'Apagar 1', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /mês anterior/i }).first().click();
  await expect(main.getByRole('button', { name: 'Selecionar movimentação COMPRA DO MES PASSADO' })).toBeVisible();
  await expect(main.getByRole('button', { name: /^Apagar/ })).toHaveCount(0);

  await main.getByRole('button', { name: 'Selecionar movimentação COMPRA DO MES PASSADO' }).click();
  await main.getByRole('button', { name: 'Apagar 1', exact: true }).click();
  await main.getByRole('alertdialog').getByRole('button', { name: 'Confirmar Apagar 1' }).click();
  await expect(page.getByText('1 lançamento excluído.')).toBeVisible();
  const rows = await account.rows('transactions');
  expect(rows.filter(r => r.deleted_at).map(r => r.description)).toEqual(['COMPRA DO MES PASSADO']);
});
