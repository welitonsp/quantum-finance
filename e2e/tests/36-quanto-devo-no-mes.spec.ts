import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

/** Quanto a pessoa já deve no mês: Hoje e Contas a pagar > Mês a mês. Dados fictícios. */
const SHOTS = process.env.QF_SHOT;

test('Hoje e Mês a mês somam cartão, financiamento, conta cadastrada e escola do extrato', async ({ page, account }) => {
  test.setTimeout(90_000);
  const bank = await account.seedAccount('Banco Aurora');
  await account.seed('debts', [{
    name: 'Financiamento da casa', creditor: 'Banco Aurora', total_cents: 1_200_000, remaining_cents: 1_200_000, interest_rate: 0,
    installments: 24, paid_installments: 0, due_day_of_month: 12, start_date: monthDate(1), category: 'financiamento',
  }]);
  await account.seed('recurring_tasks', [{
    description: 'Condomínio', value_cents: 48_000, category: 'Moradia', type: 'saida', frequency: 'mensal', due_day: 15,
    start_date: monthDate(15), auto_post: false,
  }]);
  const [card] = await account.seed('credit_cards', [{ name: 'Cartão Aurora', limit_cents: 500_000, closing_day: 28, due_day: 5 }]);
  await account.seedTransactions([
    { description: 'LOJA MONTE 02/10', category: 'Vestuário', value_cents: 10_000, date: monthDate(1), card_id: String(card!.id) },
    ...[-5, -4, -3, -2, -1].flatMap(back => [
    { description: 'PIX ESCOLA MAR', category: 'Educação', value_cents: 150_000, date: monthDate(20, back), account_id: bank },
    { description: 'PIX TRANSF PROPRIO', category: 'Moradia', value_cents: 50_500, date: monthDate(11, back), account_id: bank },
  ])]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);

  const home = page.getByTestId('divida-do-mes');
  await expect(home).toContainText(/Falta pagar em/, { timeout: 15_000 });
  await expect(home.getByRole('group', { name: 'Previsão' })).toContainText(/1\.500,00/);
  await expect(home.getByRole('group', { name: 'Contas certas' })).toContainText('Financiamentos e dívidas');
  if (SHOTS) for (const [name, width, height] of [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await home.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/hoje-${name}.png` });
  }
  await home.getByRole('button', { name: 'Ver mês a mês' }).click();

  // Um mês à frente, tudo é projetado: 500 da casa + 480 do condomínio + 1.500 da escola + 100 da parcela no cartão.
  const months = page.getByTestId('divida-meses').getByRole('button');
  await expect(months).toHaveCount(12);
  await months.nth(3).click();
  const detail = page.getByTestId('divida-detalhe');
  await expect(detail).toContainText(/2\.580,00/);
  await expect(detail).toContainText('PIX TRANSF PROPRIO ficou fora da soma');
  if (SHOTS) for (const [name, width, height] of [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/meses-${name}.png` });
  }

  await detail.getByRole('button', { name: /Tirar PIX ESCOLA MAR da soma/ }).click();
  await expect(detail).toContainText(/1\.080,00/);
  await expect(detail).not.toContainText(/2\.580,00/);
  expect(await account.rows('recurring_tasks')).toHaveLength(1);
});
