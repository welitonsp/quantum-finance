import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

/** Sobra do orçamento: só entra quando a pessoa pede, vale em todo o app e desliga com um toque. */

const month = (offset: number) => monthDate(1, offset).slice(0, 7);
const budget = (category: string, target_cents: number, offset: number) => ({ category, target_cents, month: month(offset) });

test('soma a sobra do mês passado ao limite, mantém depois de recarregar e desliga', async ({ page, account }) => {
  await account.seedAccount('Conta Teste');
  await account.seed('budgets', [
    budget('Lazer', 50_000, -1), budget('Lazer', 50_000, 0),
    budget('Transporte', 30_000, -1), budget('Transporte', 30_000, 0),
  ]);
  await account.seedTransactions([
    { description: 'Cinema', value_cents: 38_000, date: monthDate(1, -1), category: 'Lazer' },
    { description: 'Combustível', value_cents: 45_000, date: monthDate(1, -1), category: 'Transporte' },
    { description: 'Show', value_cents: 10_000, date: monthDate(1), category: 'Lazer' },
  ]);

  await page.goto('/#/planning');
  await expect(page.getByTestId('month-plan')).toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);

  // Transporte passou do limite: não entra na oferta nem desconta deste mês.
  const offer = page.getByTestId('month-plan-carry');
  await expect(offer).toContainText('120,00');
  await expect(offer).toContainText('em Lazer.');
  const lazer = page.getByRole('checkbox', { name: /Somar a sobra de .+ em Lazer/ });
  await expect(lazer).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /em Transporte/ })).toHaveCount(0);

  await offer.getByRole('button', { name: /^Somar a/ }).click();
  await expect(offer).toHaveCount(0);
  await expect(lazer).toBeChecked();
  await expect(page.getByTestId('month-plan-tiles')).toContainText('820,00'); // 620 − 100 + 300
  expect((await account.rows('budgets')).filter(b => b.carry_over)).toMatchObject([
    { category: 'Lazer', month: month(0), target_cents: 50_000 },
  ]);

  await page.reload();
  await expect(lazer).toBeChecked({ timeout: 20_000 });
  await expect(page.getByText('/ R$ 620,00')).toBeVisible();

  await lazer.click();
  await expect(lazer).not.toBeChecked();
  await expect(page.getByText('/ R$ 620,00')).toHaveCount(0);
});
