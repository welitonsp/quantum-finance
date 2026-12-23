import { expect, test, monthDate } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import type { Page } from '@playwright/test';

/** Contas a pagar: situação de cada conta, pagamento sem duplicar e desfazer. */

const isoDaysFromToday = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('sv-SE');
};

async function openBills(page: Page) {
  await page.goto('/#/contas-a-pagar');
  await expect(page.getByRole('heading', { name: 'Contas a pagar' }).first()).toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);
}

const oneOff = (description: string, due: string, value_cents: number) => ({
  description, value_cents, category: 'Moradia', type: 'saida', frequency: 'mensal',
  due_day: Number(due.slice(8)), start_date: due, end_date: due, auto_post: false,
});

test('cadastra uma conta, registra o pagamento e desfaz', async ({ page, account }) => {
  await account.seedAccount('Conta Teste');
  await openBills(page);
  await page.getByRole('button', { name: 'Nova conta' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Nome da conta').fill('Condomínio');
  await form.getByLabel('Valor (R$)').fill('1.234,56');
  await form.getByLabel('Vencimento').fill(isoDaysFromToday(1));
  await form.getByRole('button', { name: 'Salvar conta' }).click();

  const upcoming = page.getByTestId('contas-a-vencer');
  await expect(upcoming).toContainText('Condomínio');
  await expect(upcoming).toContainText('Vence amanhã');
  expect(await account.countTransactions()).toBe(0);

  await upcoming.getByRole('button', { name: /Paguei Condomínio/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar pagamento' }).click();
  await expect(page.getByTestId('contas-pagas')).toContainText('Condomínio');
  await expect.poll(() => account.countTransactions()).toBe(1);
  const [tx] = await account.rows('transactions');
  expect(tx).toMatchObject({ value_cents: 123456, type: 'saida', category: 'Moradia' });

  await page.getByRole('button', { name: /Desfazer o pagamento de Condomínio/ }).click();
  await expect(upcoming).toContainText('Condomínio');
  await expect.poll(() => account.countTransactions()).toBe(0);
});

test('conta atrasada avisa na tela Hoje e o pagamento do extrato é ligado, sem duplicar', async ({ page, account }) => {
  const due = isoDaysFromToday(-3);
  await account.seed('recurring_tasks', [oneOff('Boleto da escola', due, 45000)]);
  await account.seedTransactions([{ description: 'PAG BOLETO 0091', value_cents: 45000, date: isoDaysFromToday(-2) }]);
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: /Conta atrasada/ }).click();

  await expect(page.getByTestId('contas-atrasadas')).toContainText('Atrasada há 3 dias');
  await page.getByRole('button', { name: /Paguei Boleto da escola/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel(/PAG BOLETO 0091/).check();
  await sheet.getByRole('button', { name: 'Confirmar pagamento' }).click();
  await expect(page.getByTestId('contas-atrasadas')).toHaveCount(0);
  expect(await account.countTransactions()).toBe(1);
});

for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`cabe na tela de ${viewport.width}px`, async ({ page, account }, info) => {
    await page.setViewportSize(viewport);
    await account.seed('recurring_tasks', [
      oneOff('IPTU parcela única do apartamento da família', isoDaysFromToday(-3), 128_990),
      oneOff('Internet', isoDaysFromToday(0), 11_990),
      { ...oneOff('Academia', monthDate(1), 9_900), end_date: null, start_date: isoDaysFromToday(5), due_day: Number(isoDaysFromToday(5).slice(8)), auto_post: true },
    ]);
    await openBills(page);
    await expect(page.getByTestId('contas-atrasadas')).toBeVisible();
    await expect(page.getByTestId('contas-a-vencer')).toContainText('Vence hoje');
    await expect(page.getByTestId('contas-a-vencer')).toContainText('débito automático');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath('contas.png'), fullPage: true });
  });
}
