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
  await form.getByLabel('Repete').selectOption('unica');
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

test('parcela de dívida: Paguei abate o saldo e Desfazer devolve', async ({ page, account }) => {
  const due = isoDaysFromToday(0);
  await account.seed('debts', [{
    name: 'Financiamento do carro', total_cents: 1_000_000, remaining_cents: 900_000, interest_rate: 0, installments: 10,
    paid_installments: 1, due_day_of_month: Number(due.slice(8)), start_date: due, category: 'financiamento',
  }]);
  await openBills(page);
  const upcoming = page.getByTestId('contas-a-vencer');
  await expect(upcoming).toContainText('Parcela de Dívidas');
  await upcoming.getByRole('button', { name: /Paguei Financiamento do carro/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar pagamento' }).click();
  await expect(page.getByTestId('contas-pagas')).toContainText('Financiamento do carro');
  expect(await account.rows('debts')).toMatchObject([{ remaining_cents: 800_000, paid_installments: 2 }]);
  expect(await account.countTransactions()).toBe(1);

  await page.getByRole('button', { name: /Desfazer o pagamento de Financiamento do carro/ }).click();
  await expect(page.getByTestId('contas-pagas')).toHaveCount(0);
  expect(await account.rows('debts')).toMatchObject([{ remaining_cents: 900_000, paid_installments: 1 }]);
  await expect.poll(() => account.countTransactions()).toBe(0);
});

test('financiamento SAC: o Pix de valor redondo é ligado à parcela e abate só a amortização', async ({ page, account }) => {
  const due = isoDaysFromToday(5);
  await account.seed('debts', [{
    name: 'Financiamento do imóvel', creditor: 'Banco fictício', total_cents: 20_000_000, remaining_cents: 12_000_000, interest_rate: 0.005, installments: 200,
    paid_installments: 80, due_day_of_month: Number(due.slice(8)), start_date: isoDaysFromToday(-400), category: 'financiamento',
    amortization: 'sac', monthly_fee_cents: 1_500,
  }]);
  await account.seedTransactions([{ description: 'PIX PROPRIO', value_cents: 162_000, date: isoDaysFromToday(0) }]);
  await openBills(page);
  const upcoming = page.getByTestId('contas-a-vencer');
  await expect(upcoming).toContainText('1.615,00');
  await upcoming.getByRole('button', { name: /Paguei Financiamento do imóvel/ }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel(/PIX PROPRIO.*1\.620,00/).check();
  await sheet.getByRole('button', { name: 'Confirmar pagamento' }).click();
  await expect(page.getByTestId('contas-pagas')).toContainText('Financiamento do imóvel');
  expect(await account.rows('debts')).toMatchObject([{ remaining_cents: 11_900_000, paid_installments: 81 }]);
  expect(await account.countTransactions()).toBe(1);

  await page.goto('/#/debts');
  await expect(page.getByText(/abatem a dívida e/)).toContainText('595,00');
  await page.getByRole('button', { name: 'Atualizar saldo' }).click();
  await page.getByRole('dialog').getByLabel('Saldo devedor (R$)').fill('119.500,00');
  await page.getByRole('dialog').getByRole('button', { name: 'Atualizar' }).click();
  await expect.poll(async () => (await account.rows('debts'))[0]?.remaining_cents).toBe(11_950_000);
});

test('valor combinado: o Pix em dobro aparece pelo nome, abate inteiro e a dívida termina antes', async ({ page, account }) => {
  const due = isoDaysFromToday(5);
  await account.seed('debts', [{
    name: 'Empréstimo Fulana', creditor: 'Fulana', total_cents: 1_120_000, remaining_cents: 420_000, interest_rate: 0, installments: 45,
    paid_installments: 28, due_day_of_month: Number(due.slice(8)), start_date: isoDaysFromToday(-400), category: 'emprestimo', fixed_payment_cents: 25_000,
  }]);
  await account.seedTransactions([{ description: 'PIX TRANSF FULANA', value_cents: 50_000, date: isoDaysFromToday(0) }]);
  await openBills(page);
  const upcoming = page.getByTestId('contas-a-vencer');
  await expect(upcoming).toContainText('250,00');
  await upcoming.getByRole('button', { name: /Paguei Empréstimo Fulana/ }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel(/PIX TRANSF FULANA.*500,00/).check();
  await sheet.getByRole('button', { name: 'Confirmar pagamento' }).click();
  await expect(page.getByTestId('contas-pagas')).toContainText('Empréstimo Fulana');
  expect(await account.rows('debts')).toMatchObject([{ remaining_cents: 370_000, paid_installments: 29, installments: 44 }]);
  expect(await account.countTransactions()).toBe(1);
  await page.goto('/#/debts');
  await expect(page.getByText('29/44 parcelas pagas')).toBeVisible();
  for (const [name, width, height] of [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const) {
    if (!process.env.QF_SHOT) break;
    await page.setViewportSize({ width, height });
    await page.getByText('29/44 parcelas pagas').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.QF_SHOT}/dividas-${name}.png` });
  }
});

test('endereço antigo de Despesas Fixas abre a tela única; cadastra no cartão, pausa e exclui', async ({ page, account }) => {
  await account.seed('credit_cards', [{ name: 'Cartão Teste', closing_day: 5, due_day: 15 }]);
  await page.goto('/#/recurring');
  await expect(page.getByRole('heading', { name: 'Contas a pagar' }).first()).toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Contas cadastradas' }).click();
  await page.getByRole('button', { name: 'Nova conta' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Nome da conta').fill('Streaming');
  await form.getByLabel('Valor (R$)').fill('39,90');
  await form.getByLabel('Vencimento').fill(isoDaysFromToday(3));
  await form.getByText('Cartão', { exact: true }).first().click();
  await expect(form.getByLabel('Repete').getByRole('option')).toHaveCount(2);
  await form.getByRole('button', { name: 'Salvar conta' }).click();

  const list = page.getByTestId('contas-cadastradas');
  await expect(list).toContainText('no cartão Cartão Teste');
  await expect(page.getByTestId('cadastradas-resumo')).toContainText('39,90');
  expect(await account.rows('recurring_tasks')).toMatchObject([{ auto_post: true, frequency: 'mensal', value_cents: 3990 }]);
  await list.getByRole('button', { name: 'Pausar Streaming' }).click();
  await expect(list).toContainText('Pausada');
  await list.getByRole('button', { name: 'Excluir Streaming' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir conta' }).click();
  await expect(page.getByText('Nenhuma conta cadastrada.')).toBeVisible();
});

for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`cabe na tela de ${viewport.width}px`, async ({ page, account }, info) => {
    await page.setViewportSize(viewport);
    await account.seed('recurring_tasks', [
      oneOff('IPTU parcela única do apartamento da família', isoDaysFromToday(-3), 128_990),
      oneOff('Internet', isoDaysFromToday(0), 11_990),
      { ...oneOff('Academia', monthDate(1), 9_900), end_date: null, start_date: isoDaysFromToday(5), due_day: Number(isoDaysFromToday(5).slice(8)), auto_post: true },
    ]);
    await account.seed('debts', [{
      name: 'Financiamento do carro', total_cents: 1_000_000, remaining_cents: 900_000, interest_rate: 0.015, installments: 24,
      paid_installments: 3, due_day_of_month: Number(isoDaysFromToday(8).slice(8)), start_date: isoDaysFromToday(0), category: 'financiamento',
    }]);
    await openBills(page);
    await expect(page.getByTestId('contas-atrasadas')).toBeVisible();
    await expect(page.getByTestId('contas-a-vencer')).toContainText('Vence hoje');
    await expect(page.getByTestId('contas-a-vencer')).toContainText('débito automático');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath('contas.png'), fullPage: true });
    await page.getByRole('button', { name: 'Contas cadastradas' }).click();
    await expect(page.getByTestId('contas-cadastradas')).toContainText('débito automático');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath('cadastradas.png'), fullPage: true });
    await page.getByRole('button', { name: 'Nova conta' }).click();
    await expect(page.getByRole('dialog').getByLabel('Nome da conta')).toBeVisible();
    await page.screenshot({ path: info.outputPath('nova-conta.png') });
  });
}
