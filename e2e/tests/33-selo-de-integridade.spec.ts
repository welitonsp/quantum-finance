// Selo de Integridade: os números do banco batem com a soma dos lançamentos. Dados fictícios.
import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('confere os números, abre a origem de cada um e cabe nas três larguras', async ({ page, account }) => {
  test.setTimeout(90_000);
  const opening = { balance_cents: 100_000, opening_date: monthDate(1, -6) };
  const [bank, savings] = (await account.seed('accounts', [
    { name: 'Banco Aurora', type: 'corrente', ...opening }, { name: 'Poupança Aurora', type: 'poupanca', ...opening },
  ])).map(row => String(row.id)) as [string, string];
  const [card] = await account.seed('credit_cards', [{ name: 'Cartão Aurora', limit_cents: 500_000, closing_day: 28, due_day: 5 }]);
  const card_id = String(card!.id);
  const day = monthDate(1);
  await account.seedTransactions([
    { description: 'SALARIO EMPRESA MODELO', category: 'Salário', value_cents: 890_000, date: day, type: 'entrada', account_id: bank },
    { description: 'ENERGIA', category: 'Moradia', value_cents: 24_301, date: day, account_id: bank },
    { description: 'SUPERMERCADO SOL', category: 'Alimentação', value_cents: 92_007, date: day, card_id },
    { description: 'ESTORNO SUPERMERCADO SOL', category: 'Alimentação', value_cents: 2_007, date: day, type: 'entrada', card_id },
    { description: 'PAGAMENTO FATURA ANTIGA', category: 'Outros', value_cents: 40_003, date: day, account_id: bank, card_id, paid_invoice_month: monthDate(1, -4).slice(0, 7) },
    { description: 'DINHEIRO SEM CONTA', category: 'Lazer', value_cents: 1_500, date: day },
    { description: 'RENDIMENTO', category: 'Outros', value_cents: 420, date: day, type: 'entrada', account_id: savings },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/cofre');
  await dismissOnboardingIfPresent(page);
  const seal = page.getByTestId('selo-integridade');
  await seal.getByRole('button', { name: 'Conferir meus números' }).click({ timeout: 20_000 });
  await expect(seal.getByText('5 números conferidos, todos batem ao centavo')).toBeVisible({ timeout: 20_000 });
  await expect(seal.getByText(/^7 lançamentos lidos/)).toBeVisible();

  await seal.getByRole('button', { name: /Gastos do mês/ }).click();
  await seal.getByRole('button', { name: /Alimentação · 2 lançamentos/ }).click();
  await expect(seal.getByText('SUPERMERCADO SOL', { exact: true })).toBeVisible();
  await seal.getByRole('button', { name: /Banco Aurora/ }).click();
  await expect(seal.getByRole('button', { name: /Banco Aurora/ })).toContainText('R$ 9.256,96');
  await expect(seal.getByRole('button', { name: /Pagamentos de fatura · 1 lançamento/ })).toBeVisible();
  await expect(seal.getByText('Ainda sem saldo de extrato informado.', { exact: false })).toBeVisible();

  for (const [width, height] of [[390, 844], [1366, 768], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => seal.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.QF_SHOTS) await page.screenshot({ path: `${process.env.QF_SHOTS}/selo-${width}.png` });
  }
});
