import { expect, test } from '../helpers/app';

const SHOTS = process.env.QF_SHOTS;

// A conta que não foi conferida com o extrato aparece em Hoje até bater. Dados fictícios.
test('conferir o mês passado pela tela Hoje, até o saldo bater', async ({ page, account }) => {
  await account.seed('accounts', [{ name: 'Banco Aurora', type: 'corrente', balance_cents: 50_000, opening_date: '2026-01-01' }]);

  await page.goto('/#/dashboard');
  const notice = page.getByTestId('month-close');
  await expect(notice.getByText('Ainda não conferida')).toBeVisible({ timeout: 20_000 });
  if (SHOTS) {
    for (const [device, width] of [['celular', 390], ['notebook', 1366], ['computador', 1920]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await notice.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/conferir-${device}.png` });
    }
  }

  const dialog = page.getByRole('dialog', { name: /Fechar o mês/ });
  const check = async (balance: string) => {
    await notice.getByRole('button', { name: 'Conferir Banco Aurora' }).click();
    await dialog.getByLabel('Saldo do extrato (R$)').fill(balance);
    await dialog.getByRole('button', { name: 'Conferir' }).click();
    await expect(dialog.getByRole('status')).toBeVisible();
    await dialog.getByRole('button', { name: 'Fechar' }).click();
  };

  await check('480,00');
  await expect(notice.getByText(/Diferença de R\$\s*20,00/)).toBeVisible();
  await check('500,00');
  await expect(notice).toBeHidden();
});
