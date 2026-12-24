import { expect, test, type SeedTransaction } from '../helpers/app';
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
  await page.getByRole('button', { name: 'Ver gastos' }).click({ timeout: 20_000 });

  const rows = page.getByRole('list', { name: 'Gastos por categoria' }).getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText(/Mercado.*600,00/);
  await expect(rows.nth(1)).toContainText(/Educação.*250,00/);
  await expect(rows.nth(2)).toContainText(/Lanches e restaurantes.*100,00/);
  await rows.nth(0).getByRole('button').click();
  await expect(page.getByRole('list', { name: 'Lançamentos de Mercado' })).toContainText('SUPERMERCADO SOL');
});
