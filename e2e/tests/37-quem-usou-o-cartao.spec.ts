// Quem comprou e como pagou: da fatura em PDF até Movimentações e Cartões. Dados fictícios.
import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { syntheticItauInvoicePdf } from '../fixtures/syntheticItauInvoicePdf';

const invoice = {
  name: 'dezembro.pdf',
  mimeType: 'application/pdf',
  buffer: syntheticItauInvoicePdf({
    due: '05/12/2026', total: '400,00',
    holders: { 0: 'FULANA DE TAL (final 1111)', 3: 'BELTRANO DE TAL (final 2222)' },
    rows: [
      ['10/11', 'MERCADO SOL', '100,00', 'celular'],
      ['11/11', 'LIVRARIA LUA', '50,00', 'virtual'],
      ['12/11', 'POSTO MAR', '30,00'],
      ['13/11', 'FARMACIA VALE', '200,00', 'senha'],
      ['14/11', 'PADARIA MONTE', '20,00', 'celular'],
    ],
  }),
};

test('a fatura diz quem comprou e como pagou, em Movimentações e em Cartões', async ({ page, account }) => {
  test.setTimeout(120_000);
  await account.seed('credit_cards', [{ name: 'Cartão fictício', limit_cents: 500000, closing_day: 28, due_day: 5 }]);
  await page.goto('/');
  await expect(page.getByText('Saldo em Caixa').first()).toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Importar arquivo de extrato', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Importar extrato' });
  // Dois arquivos abrem o lote; o segundo não fecha com o total e fica de fora.
  await dialog.locator('input[type="file"]').setInputFiles([invoice, {
    ...invoice, name: 'outra.pdf',
    buffer: syntheticItauInvoicePdf({ due: '05/11/2026', total: '9,00', rows: [['10/10', 'LOJA FORA', '8,00']] }),
  }]);
  await dialog.getByRole('button', { name: 'Importar 5 lançamentos', exact: true }).click();
  await expect(dialog.getByText('5 lançamentos gravados em 1 fatura')).toBeVisible();
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();

  const saved = await account.rows('transactions');
  expect(Object.fromEntries(saved.map(row => [row.description, [row.card_holder, row.card_final, row.card_channel]]))).toEqual({
    'MERCADO SOL': ['FULANA DE TAL', '1111', 'carteira_digital'],
    'LIVRARIA LUA': ['FULANA DE TAL', '1111', 'virtual'],
    'POSTO MAR': ['FULANA DE TAL', '1111', null],
    'FARMACIA VALE': ['BELTRANO DE TAL', '2222', 'cartao_senha'],
    'PADARIA MONTE': ['BELTRANO DE TAL', '2222', 'carteira_digital'],
  });

  await page.goto('/#/cards');
  await page.getByRole('button', { name: /Ver gastos/ }).click({ timeout: 20_000 });
  const people = page.getByRole('list', { name: 'Gastos por pessoa' }).getByRole('listitem');
  await expect(people).toHaveCount(2);
  await expect(people.filter({ hasText: 'Beltrano' })).toContainText('220,00');
  await expect(people.filter({ hasText: 'Fulana' })).toContainText('180,00');
  await expect(page.getByRole('list', { name: 'Gastos por forma de pagamento' })).toContainText('Fatura não informa');

  // Filtros de Movimentações: só as compras de uma pessoa, e só as do celular.
  await page.goto('/#/history');
  await page.getByRole('button', { name: 'Tudo', exact: true }).click();
  await expect(page.getByText('Fulana · Celular').first()).toBeVisible();
  await page.getByLabel('Quem usou o cartão').selectOption({ label: 'Beltrano' });
  await expect(page.getByText('FARMACIA VALE').first()).toBeVisible();
  await expect(page.getByText('MERCADO SOL')).toHaveCount(0);
  await page.getByLabel('Como a compra no cartão foi paga').selectOption({ label: 'Celular' });
  await expect(page.getByText('PADARIA MONTE').first()).toBeVisible();
  await expect(page.getByText('FARMACIA VALE')).toHaveCount(0);
});
