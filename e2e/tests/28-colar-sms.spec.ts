import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { syntheticItauInvoicePdf } from '../fixtures/syntheticItauInvoicePdf';

/** Cola o SMS, lança a compra e depois importa a fatura: a compra conta uma vez só. Dados fictícios. */
const sms = (store: string, value: string, date: string, time: string) =>
  `Compra aprovada no seu CARTAO FICTICIO final 1234 - ${store} valor RS ${value} em ${date}, as ${time}.`;

test('compra colada do SMS entra uma vez e a linha da fatura toma o lugar dela', async ({ page, account }) => {
  test.setTimeout(90_000);
  const [card] = await account.seed('credit_cards', [{ name: 'Cartão fictício', limit_cents: 500000, closing_day: 28, due_day: 5 }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/cards');
  await dismissOnboardingIfPresent(page);
  const open = page.getByRole('button', { name: 'Colar SMS', exact: true });
  await open.click({ timeout: 20_000 });
  const sheet = page.getByRole('dialog', { name: 'Colar SMS do cartão' });
  const text = [sms('MERCADO FICTICIO', '100,00', '10/10/2026', '07h31'), sms('CAFE FICTICIO', '20,00', '11/10/2026', '09h00')].join('\n');
  await sheet.getByLabel(/Copie o SMS/).fill(text);
  await expect(sheet.getByRole('list', { name: 'Compras lidas' }).getByRole('checkbox', { checked: true })).toHaveCount(2);
  if (process.env.QF_SHOT) { await page.waitForTimeout(600); 
    for (const [name, width, height] of [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${process.env.QF_SHOT}/colar-${name}.png` });
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  expect(await account.countTransactions()).toBe(0);
  await sheet.getByRole('button', { name: /Lançar 2 compras/ }).click();
  await expect(sheet).toBeHidden();
  expect((await account.rows('transactions')).every(row => row.card_id === card!.id && String(row.fit_id).startsWith('sms:'))).toBe(true);

  // Colar de novo não repete.
  await open.click();
  await sheet.getByLabel(/Copie o SMS/).fill(text);
  await expect(sheet.getByText('Já está no app.')).toHaveCount(2);
  await expect(sheet.getByRole('button', { name: 'Nada novo para lançar' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Fechar' }).click();

  // A fatura traz só uma das duas.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#/history');
  await page.getByRole('button', { name: 'Importar arquivo de extrato', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Importar extrato' });
  const invoice = (due: string, rows: [string, string, string][], total: string) =>
    ({ name: `${due.slice(3, 5)}.pdf`, mimeType: 'application/pdf', buffer: syntheticItauInvoicePdf({ due, total, rows }) });
  await dialog.locator('input[type="file"]').setInputFiles([
    invoice('05/11/2026', [['10/10', 'MERCADO FICTICIO', '100,00'], ['12/10', 'POSTO FICTICIO', '80,00']], '180,00'),
    invoice('05/10/2026', [['10/09', 'FARMACIA FICTICIA', '50,00']], '50,00'),
  ]);
  await dialog.getByRole('button', { name: 'Importar 3 lançamentos', exact: true }).click();
  await expect(dialog.getByText('3 lançamentos gravados em 2 faturas')).toBeVisible();
  const live = (await account.rows('transactions')).filter(row => row.deleted_at === null);
  expect(live.map(row => `${row.description} ${row.source}`).sort())
    .toEqual(['CAFE FICTICIO manual', 'FARMACIA FICTICIA pdf', 'MERCADO FICTICIO pdf', 'POSTO FICTICIO pdf']);
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();

  await page.goto('/#/cards');
  await expect(page.getByText(/Uma compra lançada por SMS não apareceu/)).toBeVisible({ timeout: 20_000 });
  await open.click();
  await sheet.getByLabel(/Copie o SMS/).fill(text);
  await expect(sheet.getByText('Já está na fatura importada.')).toHaveCount(1);
  await expect(sheet.getByText('Já está no app.')).toHaveCount(1);
});
