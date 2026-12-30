import { expect, monthDate, test, type SeedTransaction } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('Cartões mostra onde mais se gasta e abre as compras da categoria', async ({ page, account }) => {
  const [card] = await account.seed('credit_cards', [{ name: 'Cartão fictício', limit_cents: 500000, closing_day: 28, due_day: 5 }]);
  const buy = (description: string, category: string, value_cents: number, date: string): SeedTransaction =>
    ({ description, category, value_cents, date, type: 'saida', card_id: String(card!.id) });
  await account.seedTransactions([
    buy('SUPERMERCADO SOL', 'Alimentação', 60_000, '2026-10-02'),
    buy('LANCHONETE LUA', 'Alimentação', 10_000, '2026-10-03'),
    buy('ESCOLA MAR', 'Educação', 30_000, '2026-10-04'),
    { ...buy('ESTORNO ESCOLA MAR', 'Reembolso', 5_000, '2026-10-05'), type: 'entrada' },
    buy('SUPERMERCADO SOL', 'Alimentação', 40_000, '2026-09-02'),
  ]);
  await page.goto('/#/cards');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: /Ver gastos/ }).click({ timeout: 20_000 });

  const rows = page.getByRole('list', { name: 'Gastos por categoria' }).getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText(/Mercado.*600,00/);
  await expect(rows.nth(1)).toContainText(/Educação.*250,00/);
  await expect(rows.nth(2)).toContainText(/Lanches e restaurantes.*100,00/);
  await rows.nth(0).getByRole('button').click();
  await expect(page.getByRole('list', { name: 'Lançamentos de Mercado' })).toContainText('SUPERMERCADO SOL');

  // Troca a categoria sem sair da aba, grava no banco e desfaz.
  await page.getByRole('button', { name: 'Todos os gastos' }).click();
  await rows.nth(1).getByRole('button').click();
  await page.getByRole('button', { name: /^ESCOLA MAR.*Trocar categoria/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Trocar categoria' });
  await dialog.getByRole('radio', { name: 'Filhos' }).click();
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Todos os gastos' }).click();
  await expect(rows.nth(1)).toContainText(/Filhos.*250,00/);
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(rows.nth(1)).toContainText(/Educação.*250,00/);
});

test('o painel do cartão prevê as parcelas que faltam sem gravar nada', async ({ page, account }) => {
  const [card] = await account.seed('credit_cards', [{ name: 'Cartão fictício', limit_cents: 500000, closing_day: 28, due_day: 5 }]);
  await account.seedTransactions([
    { description: 'LOJA MONTE 02/12', category: 'Eletrônicos', value_cents: 12_345, date: monthDate(5, -1), type: 'saida', card_id: String(card!.id) },
  ]);
  await page.goto('/#/cards');
  await dismissOnboardingIfPresent(page);
  const parcelas = page.getByRole('list', { name: 'Parcelas por vir' }).getByRole('listitem');
  await expect(parcelas).toHaveCount(1, { timeout: 20_000 });
  await expect(parcelas.first()).toContainText(/LOJA MONTE.*de 12 já cobradas.*123,45/);
  await expect(page.getByTestId('faturas-seguintes')).toContainText('R$');
  expect(await account.countTransactions()).toBe(1);
});
