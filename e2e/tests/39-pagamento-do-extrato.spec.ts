// Pagamento ligado ao extrato: escolher em Dívidas e em Contas a pagar, e dizer a dívida ao categorizar. Dados fictícios.
import type { Page } from '@playwright/test';
import { expect, test, type TestAccount } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';

const SHOTS = process.env.QF_SHOTS;
const SIZES = [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const;
const shot = async (page: Page, name: string) => {
  if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/${name}.png` }); }
};
const today = () => new Date().toLocaleDateString('sv-SE');

async function seed(account: TestAccount, fulana = 'PIX TRANSF FULANA') {
  await account.seedAccount('Banco Aurora');
  const base = { creditor: 'Banco Aurora', due_day_of_month: Number(today().slice(8)), start_date: '2024-01-10', created_at: '2024-01-10T12:00:00Z',
    amortization: 'price', monthly_fee_cents: 0, fixed_payment_cents: null };
  await account.seed('debts', [
    { ...base, name: 'Empréstimo Fulana', creditor: 'Fulana', total_cents: 500_000, remaining_cents: 300_000, interest_rate: 0, installments: 20,
      paid_installments: 8, category: 'emprestimo', fixed_payment_cents: 25_000 },
    { ...base, name: 'Imóvel fictício', total_cents: 20_000_000, remaining_cents: 12_000_000, interest_rate: 0.005, installments: 200,
      paid_installments: 80, category: 'financiamento', amortization: 'sac', monthly_fee_cents: 1_500 },
  ]);
  await account.seedTransactions([
    { description: fulana, value_cents: 25_000, date: today(), category: 'Diversos' },
    { description: 'PIX PROPRIO', value_cents: 162_000, date: today(), category: 'Diversos' },
    { description: 'PADARIA AURORA', value_cents: 1_890, date: today(), category: 'Diversos' },
  ]);
}
const debt = async (account: TestAccount, name: string) => (await account.rows('debts')).find(d => d.name === name);

for (const [device, width, height] of SIZES) {
  test(`Dívidas: a parcela é escolhida no extrato (${device})`, async ({ page, account }) => {
    await seed(account);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/debts');
    await dismissOnboardingIfPresent(page);
    await page.getByText('Imóvel fictício').first().scrollIntoViewIfNeeded();
    const card = page.locator('div.rounded-xl', { has: page.getByRole('button', { name: 'Excluir dívida Imóvel fictício' }) }).last();
    await card.getByRole('button', { name: 'Paguei a parcela' }).click();
    const dialog = page.getByRole('dialog', { name: 'Paguei a parcela' });
    await dialog.getByLabel(/PIX PROPRIO/).check();
    await expect(dialog.getByText(/Abate R\$\s1\.000,00 do saldo/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Procurar no extrato' }).click();
    await expect(dialog.getByLabel(/PADARIA AURORA/)).toBeVisible();
    const panel = (await dialog.locator('> div').boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(0);
    expect(panel.y + panel.height).toBeLessThanOrEqual(height);
    expect(panel.x + panel.width).toBeLessThanOrEqual(width);
    await shot(page, `dividas-${device}`);
    await dialog.getByRole('button', { name: 'Registrar parcela' }).click();
    await expect(dialog).toBeHidden();
    expect(await debt(account, 'Imóvel fictício')).toMatchObject({ remaining_cents: 11_900_000, paid_installments: 81 });
    expect(await account.countTransactions()).toBe(3);
  });

  test(`Movimentações: categorizar já abate a dívida, e Desfazer devolve (${device})`, async ({ page, account }) => {
    await seed(account);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/history');
    await dismissOnboardingIfPresent(page);
    const main = page.getByRole('main');
    await main.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }).fill('PIX');
    await main.getByRole('button', { name: 'Marcar todos os resultados' }).click();
    await main.getByRole('button', { name: 'Re-categorizar' }).click();
    const which = main.getByLabel('É pagamento de financiamento ou empréstimo?');
    await main.getByRole('combobox', { name: 'Selecionar nova categoria' }).selectOption('Empréstimos');
    await which.selectOption({ label: 'Empréstimo Fulana' });
    await expect(main.getByText(/Os 2 lançamentos abatem o saldo de Empréstimo Fulana/)).toBeVisible();
    expect((await measureWidth(page)).overflow).toBeLessThanOrEqual(1);
    await which.scrollIntoViewIfNeeded();
    await shot(page, `lote-${device}`);
    await main.getByRole('button', { name: 'Aplicar', exact: true }).click();
    await expect.poll(async () => (await debt(account, 'Empréstimo Fulana'))?.remaining_cents).toBe(113_000);
    await page.getByRole('status').filter({ hasText: 'a menos no saldo' }).getByRole('button', { name: 'Desfazer' }).click();
    await expect.poll(async () => (await debt(account, 'Empréstimo Fulana'))?.remaining_cents).toBe(300_000);
  });
}

for (const [device, width, height] of SIZES) {
  test(`formulário: escolher a dívida ao editar um lançamento (${device})`, async ({ page, account }) => {
    await seed(account);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/history');
    await dismissOnboardingIfPresent(page);
    if (width < 768) await page.getByRole('button', { name: 'Mostrar detalhes de PIX TRANSF FULANA' }).click();
    await page.getByRole('button', { name: /Editar.*PIX TRANSF FULANA/ }).first().click();
    const form = page.getByRole('dialog', { name: 'Editar Transação' });
    const which = form.getByLabel('É pagamento de financiamento ou empréstimo?');
    await which.selectOption({ label: 'Empréstimo Fulana (parece este)' });
    await expect(form.getByText(/Ao salvar: Abate R\$\s250,00/)).toBeVisible();
    await which.scrollIntoViewIfNeeded();
    await shot(page, `formulario-${device}`);
    await form.getByRole('button', { name: 'Atualizar' }).click();
    await expect.poll(async () => (await debt(account, 'Empréstimo Fulana'))?.remaining_cents).toBe(275_000);
    await expect.poll(async () => (await account.rows('transactions')).find(t => t.description === 'PIX TRANSF FULANA')?.category).toBe('Empréstimos');
    expect(await account.countTransactions()).toBe(3);
  });

  test(`Contas a pagar: procurar no extrato por valor (${device})`, async ({ page, account }) => {
    const due = today();
    await account.seed('recurring_tasks', [{
      description: 'Escola fictícia', value_cents: 45_000, category: 'Educação', type: 'saida', frequency: 'mensal',
      due_day: Number(due.slice(8)), start_date: due, end_date: due, auto_post: false,
    }]);
    await account.seedTransactions([{ description: 'PIX COLEGIO AURORA', value_cents: 47_310, date: due }]);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/contas-a-pagar');
    await dismissOnboardingIfPresent(page);
    await page.getByRole('button', { name: /Paguei Escola fictícia/ }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Procurar no extrato' }).click();
    await sheet.getByLabel('Procurar no extrato por nome ou valor').fill('473,10');
    await sheet.getByLabel(/PIX COLEGIO AURORA/).check();
    await expect(sheet.getByText(/Vale o valor do extrato/)).toBeVisible();
    await shot(page, `contas-${device}`);
    await sheet.getByRole('button', { name: 'Confirmar pagamento' }).click();
    await expect(page.getByTestId('contas-pagas')).toContainText('473,10');
    expect(await account.countTransactions()).toBe(1);
  });
}
