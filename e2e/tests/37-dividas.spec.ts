import type { Page } from '@playwright/test';
import { expect, monthDate, test, type TestAccount } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';

/** Dívidas de ponta a ponta contra o banco local: cadastrar, pagar, desfazer, acertar o saldo e excluir. Dados fictícios. */
const SHOTS = process.env.QF_SHOTS;
const shot = async (page: Page, name: string, fullPage = false) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
};

async function openDebts(page: Page, account: TestAccount) {
  await account.seedAccount('Banco Aurora');
  await page.goto('/#/debts');
  await dismissOnboardingIfPresent(page);
}

test('cadastra, paga a parcela, desfaz, acerta o saldo e exclui', async ({ page, account }) => {
  await openDebts(page, account);
  await page.getByRole('button', { name: 'Adicionar Dívida' }).click();
  const add = page.getByRole('dialog', { name: 'Adicionar dívida' });
  await add.getByLabel('Nome da dívida').fill('Empréstimo fictício');
  await add.getByLabel('Credor').fill('Banco Aurora');
  await add.getByLabel('Valor da parcela (R$)').fill('500,00');
  await add.getByLabel('Nº de parcelas').fill('10');
  await add.getByLabel('Parcelas já pagas').fill('4');
  await add.getByLabel('Dia do vencimento').fill('5');
  await expect(add.getByRole('status')).toContainText('Faltam 6 parcelas');
  await add.getByRole('button', { name: 'Salvar' }).click();
  await expect(add).toBeHidden();
  await expect(page.getByText('4/10 parcelas pagas')).toBeVisible();

  await page.getByRole('button', { name: 'Paguei a parcela' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Registrar parcela' }).click();
  await expect(page.getByText('5/10 parcelas pagas')).toBeVisible();
  expect(await account.rows('debts')).toEqual([expect.objectContaining({ remaining_cents: 250_000, paid_installments: 5 })]);

  await page.getByRole('button', { name: 'Ver pagamentos' }).click();
  await page.getByRole('button', { name: /Desfazer pagamento de/ }).click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('4/10 parcelas pagas')).toBeVisible();

  await page.getByRole('button', { name: 'Atualizar saldo' }).click();
  const balance = page.getByRole('dialog', { name: 'Atualizar saldo' });
  await balance.getByLabel('Saldo devedor (R$)').fill('2.900,00');
  await balance.getByRole('button', { name: 'Atualizar' }).click();
  await expect(balance).toBeHidden();
  expect(await account.rows('debts')).toEqual([expect.objectContaining({ remaining_cents: 290_000, paid_installments: 4 })]);

  await page.getByRole('button', { name: 'Excluir dívida Empréstimo fictício' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'Excluir dívida Empréstimo fictício' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
  await expect(page.getByText('Nenhuma dívida ativa')).toBeVisible();
  expect(await account.rows('debts')).toEqual([]);
});

test('falha ao carregar avisa e «Tentar de novo» traz as dívidas', async ({ page, account }) => {
  await account.seed('debts', [{
    name: 'Empréstimo fictício', creditor: 'Banco Aurora', total_cents: 500_000, remaining_cents: 300_000, interest_rate: 0,
    installments: 10, paid_installments: 4, due_day_of_month: 5, start_date: monthDate(1, -4), category: 'emprestimo',
  }]);
  await page.route(/\/rest\/v1\/debts/, route => route.fulfill({ status: 500, json: { message: 'fictício' } }));
  await openDebts(page, account);
  await expect(page.getByText('Não foi possível carregar suas dívidas. Nada foi apagado.')).toBeVisible();
  await expect(page.getByText('Nenhuma dívida ativa')).toBeHidden();
  await page.unroute(/\/rest\/v1\/debts/);
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page.getByText('4/10 parcelas pagas')).toBeVisible();
});

for (const [device, width, height] of [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const) {
  test(`tela e janelas cabem no ${device}`, async ({ page, account }) => {
    const debt = (over: Record<string, unknown>) => ({
      creditor: 'Banco Aurora', interest_rate: 0, installments: 10, paid_installments: 4, due_day_of_month: 12, start_date: monthDate(1, -4),
      category: 'emprestimo', total_cents: 500_000, remaining_cents: 300_000, ...over,
    });
    // Um por vez: a ordem de cadastro é a ordem dos cartões na tela.
    for (const row of [
      debt({ name: 'Empréstimo quitado', remaining_cents: 0, paid_installments: 10, active: false }),
      debt({ name: 'Empréstimo Fulana', fixed_payment_cents: 50_000, creditor: 'Fulana' }),
      debt({ name: 'Consignado fictício (rubrica 900010)', due_day_of_month: 1 }),
      debt({ name: 'Imóvel fictício', category: 'financiamento', total_cents: 20_000_000, remaining_cents: 12_000_000, interest_rate: 0.005,
        installments: 200, paid_installments: 80, amortization: 'sac', monthly_fee_cents: 1_500 }),
    ]) await account.seed('debts', [row]);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDebts(page, account);
    await expect(page.getByText('Descontado no contracheque')).toBeVisible();
    await shot(page, `tela-${device}`, true);
    expect(await measureWidth(page)).toMatchObject({ gaps: [], emptyColumns: [], overflow: 0 });

    for (const [button, dialogName, name] of [
      ['Adicionar Dívida', 'Adicionar dívida', 'cadastro'], ['Ler contrato', 'Ler contrato do banco', 'contrato'],
      ['Abater pagamento', 'Abater pagamento', 'abater'], ['Atualizar saldo', 'Atualizar saldo', 'saldo'],
      ['Excluir dívida Empréstimo Fulana', 'Confirmar exclusão da dívida', 'excluir'],
    ] as const) {
      await page.getByRole('button', { name: button, exact: true }).first().click();
      const dialog = page.getByRole('dialog', { name: dialogName });
      const overlay = await dialog.boundingBox();
      expect(overlay).toEqual({ x: 0, y: 0, width, height });
      const panel = (await dialog.locator('> div').boundingBox())!;
      expect(panel.y).toBeGreaterThanOrEqual(0);
      expect(panel.y + panel.height).toBeLessThanOrEqual(height);
      await shot(page, `${name}-${device}`);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });
}
