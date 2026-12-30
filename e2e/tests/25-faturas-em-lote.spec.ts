import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { syntheticItauInvoicePdf, type SyntheticInvoice } from '../fixtures/syntheticItauInvoicePdf';

const pdf = (name: string, invoice: SyntheticInvoice) =>
  ({ name, mimeType: 'application/pdf', buffer: syntheticItauInvoicePdf(invoice) });

const files = [
  pdf('outubro.pdf', { due: '05/10/2026', total: '150,00', rows: [['10/09', 'MERCADO FICTICIO', '100,00'], ['12/09', 'FARMACIA FICTICIA', '50,00']] }),
  pdf('novembro.pdf', { due: '05/11/2026', total: '40,00', rows: [['10/10', 'CAFE FICTICIO', '20,00'], ['10/10', 'CAFE FICTICIO', '20,00']] }),
  // O total impresso não bate com as linhas: não pode entrar.
  pdf('dezembro.pdf', { due: '05/12/2026', total: '999,00', rows: [['10/11', 'POSTO FICTICIO', '80,00']] }),
];

test('importa várias faturas de uma vez, deixa de fora a que não fecha e não duplica ao repetir', async ({ page, account }) => {
  test.setTimeout(90_000);
  const [card] = await account.seed('credit_cards', [{ name: 'Cartão fictício', limit_cents: 500000, closing_day: 28, due_day: 5 }]);
  await page.goto('/');
  await expect(page.getByText('Saldo em Caixa').first()).toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);
  const open = page.getByRole('button', { name: 'Importar arquivo de extrato', exact: true }).first();
  const dialog = page.getByRole('dialog', { name: 'Importar extrato' });

  await open.click();
  await dialog.locator('input[type="file"]').setInputFiles(files);
  await expect(dialog.getByLabel('Cartão das faturas')).toHaveValue(String(card!.id));
  await expect(dialog.getByRole('list', { name: 'Faturas para importar' }).getByRole('checkbox')).toHaveCount(2);
  await expect(dialog.getByText(/As linhas somam R\$\s*80,00, mas a fatura diz R\$\s*999,00/)).toBeVisible();
  expect(await account.countTransactions()).toBe(0);

  await dialog.getByRole('button', { name: 'Importar 4 lançamentos', exact: true }).click();
  await expect(dialog.getByText('4 lançamentos gravados em 2 faturas')).toBeVisible();
  const saved = await account.rows('transactions');
  expect(saved).toHaveLength(4);
  expect(saved.every(row => row.card_id === card!.id && row.account_id === null)).toBe(true);
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();

  await open.click();
  await dialog.locator('input[type="file"]').setInputFiles(files.slice(0, 2));
  await expect(dialog.getByText('Já está toda no app')).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Nada novo para importar' })).toBeDisabled();
  expect(await account.countTransactions()).toBe(4);
});

test('parcela nova segue a categoria da anterior e estorno não fica sem categoria', async ({ page, account }) => {
  test.setTimeout(90_000);
  const [card] = await account.seed('credit_cards', [{ name: 'Cartão fictício', limit_cents: 500000, closing_day: 28, due_day: 5 }]);
  await account.seed('transactions', [{
    description: 'LOJA FICTICIA 03/10', value_cents: 5000, type: 'saida', category: 'Assinaturas',
    date: '2026-10-11', card_id: card!.id, source: 'pdf',
  }]);
  await page.goto('/');
  await expect(page.getByText('Saldo em Caixa').first()).toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Importar arquivo de extrato', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Importar extrato' });
  await dialog.locator('input[type="file"]').setInputFiles([
    pdf('dezembro.pdf', { due: '05/12/2026', total: '40,00', rows: [['11/08', 'LOJA FICTICIA 04/10', '50,00'], ['12/11', 'Google One', '- 10,00']] }),
    pdf('janeiro.pdf', { due: '05/01/2027', total: '50,00', rows: [['11/08', 'LOJA FICTICIA 05/10', '50,00']] }),
  ]);
  await dialog.getByRole('button', { name: 'Importar 3 lançamentos', exact: true }).click();
  await expect(dialog.getByText('3 lançamentos gravados em 2 faturas')).toBeVisible();
  const saved = await account.rows('transactions');
  expect(Object.fromEntries(saved.map(row => [row.description, row.category]))).toEqual({
    'LOJA FICTICIA 03/10': 'Assinaturas',
    'LOJA FICTICIA 04/10': 'Assinaturas',
    'LOJA FICTICIA 05/10': 'Assinaturas',
    'ESTORNO Google One': 'Estorno de compra',
  });
});
