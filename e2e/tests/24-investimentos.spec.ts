import { expect, test, monthDate } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import type { Page } from '@playwright/test';

/** Investimentos: cadastrar pelo extrato, informar saldo e ver a rentabilidade. */

const today = () => new Date().toLocaleDateString('sv-SE');

async function open(page: Page) {
  await page.goto('/#/investimentos');
  await expect(page.getByRole('heading', { name: 'Investimentos' }).first()).toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);
}

test('do extrato ao rendimento, com aporte fora do ganho e saldo igual em Contas', async ({ page, account }) => {
  const bank = await account.seedAccount('Conta Teste');
  await account.seedTransactions([
    { description: 'APLICACAO FUNDO TESTE', value_cents: 450_000, date: monthDate(1, -2), category: 'Investimento', account_id: bank },
    { description: 'APLICACAO FUNDO TESTE', value_cents: 100_000, date: monthDate(1, -1), category: 'Investimento', account_id: bank },
  ]);
  await open(page);

  const found = page.getByTestId('movimentos-sem-investimento');
  await expect(found.getByRole('listitem')).toHaveCount(2);
  await found.getByRole('listitem').filter({ hasText: '4.500,00' }).getByRole('button', { name: /Criar investimento/ }).click();
  await expect(page.getByRole('dialog').getByLabel('Nome do investimento')).toHaveValue('FUNDO TESTE');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar investimento' }).click();
  const card = page.getByTestId('investimento');
  await expect(card).toContainText('4.500,00');

  await found.getByRole('button', { name: /^Ligar/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'FUNDO TESTE' }).click();
  await expect(found).toHaveCount(0);
  await expect(card).toContainText('5.500,00');

  await card.getByRole('button', { name: /Informar saldo/ }).click();
  await page.getByRole('dialog').getByLabel('Saldo (R$)').fill('5.610,00');
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('+R$ 110,00');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar saldo' }).click();
  await expect(card).toContainText('+R$ 110,00');
  await expect(card).toContainText('5.610,00');
  await expect(card.getByText(/^\+\d,\d\d%$/).first()).toBeVisible();
  expect(await account.rows('account_reconciliations')).toMatchObject([{ statement_cents: 561_000, computed_cents: 550_000 }]);

  await page.getByRole('tab', { name: 'Patrimônio' }).or(page.getByRole('button', { name: 'Patrimônio' })).first().click();
  await expect(page.getByText('Total de Ativos')).toBeVisible();
  await page.goto('/#/accounts');
  await expect(page.getByRole('listitem').filter({ hasText: 'FUNDO TESTE' })).toContainText('5.610,00');
  await page.getByRole('button', { name: 'Ver rentabilidade de FUNDO TESTE' }).click();
  await card.getByText('Ver cada saldo').click();
  await card.getByRole('button', { name: /Apagar o saldo/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Apagar saldo' }).click();
  await expect(card).toContainText('5.500,00');
  expect(await account.rows('account_reconciliations')).toHaveLength(0);
});

for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`cabe na tela de ${viewport.width}px`, async ({ page, account }, info) => {
    await page.setViewportSize(viewport);
    const start = monthDate(0, -3);
    const [selic, cdb] = await account.seed('accounts', [
      { name: 'Tesouro Selic 2031', type: 'investimento', balance_cents: 1_000_000, opening_date: start },
      { name: 'CDB Banco Exemplo', type: 'investimento', balance_cents: 500_000, opening_date: start },
    ]);
    const point = (id: unknown, offset: number, cents: number) => {
      const date = offset === 1 ? today() : monthDate(0, offset);
      return { account_id: id, month: date.slice(0, 7), reference_date: date, statement_cents: cents, computed_cents: 0 };
    };
    await account.seed('account_reconciliations', [
      point(selic!.id, -2, 1_009_100), point(selic!.id, -1, 1_018_350), point(selic!.id, 0, 1_228_900), point(selic!.id, 1, 1_237_400),
      point(cdb!.id, -2, 504_400), point(cdb!.id, -1, 508_950), point(cdb!.id, 0, 507_200), point(cdb!.id, 1, 511_800),
    ]);
    await account.seedTransactions([
      { description: 'Aplicação em Tesouro', value_cents: 200_000, type: 'entrada', category: 'Investimento', date: monthDate(10, -1), account_id: selic!.id as string },
      { description: 'APLICACAO FUNDO XYZ', value_cents: 150_000, category: 'Investimento', date: monthDate(12, -1) },
    ]);
    await open(page);
    await expect(page.getByTestId('investimentos-total')).toContainText('%');
    await page.getByText('Ver cada saldo').first().click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath('investimentos.png'), fullPage: true });
    await page.getByRole('button', { name: /Informar saldo/ }).first().click();
    await page.getByRole('dialog').getByLabel('Saldo (R$)').fill('12.400,00');
    await page.screenshot({ path: info.outputPath('informar.png') });
  });
}
