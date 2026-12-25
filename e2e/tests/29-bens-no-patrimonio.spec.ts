import { expect, test } from '../helpers/app';

// Casa financiada: a dívida já descontava, agora o bem também conta. Dados fictícios.
test('casa entra no patrimônio e não no saldo das contas', async ({ page, account }) => {
  await account.seedAccount('Conta Teste');
  await account.seed('debts', [{
    name: 'Financiamento fictício', total_cents: 9_000_000, remaining_cents: 4_000_000, interest_rate: 0,
    installments: 100, paid_installments: 50, due_day_of_month: 12, start_date: '2022-01-12', category: 'financiamento',
  }]);

  await page.goto('/#/patrimonio');
  const main = page.getByRole('main');
  await expect(main.getByText(/40\.000,00/).first()).toBeVisible({ timeout: 20_000 });
  const accountsCard = main.getByRole('button', { name: 'Ir para Contas' });
  const accountsBefore = await accountsCard.innerText();

  await main.getByRole('button', { name: 'Adicionar bem' }).click();
  const dialog = page.getByRole('dialog', { name: 'Adicionar bem' });
  await dialog.getByLabel('Nome do bem').fill('Casa fictícia');
  await dialog.getByLabel('Quanto vale hoje (R$)').fill('200.000,00');
  await dialog.getByRole('button', { name: 'Salvar bem' }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByText('Casa fictícia')).toBeVisible();
  await expect(main.getByText('1 conta + 1 bem')).toBeVisible();
  expect(await accountsCard.innerText()).toBe(accountsBefore);

  // Mesmo patrimônio na tela Contas, onde o bem não vira saldo.
  const netWorth = await main.getByText('Patrimônio Líquido').locator('..').locator('p').nth(1).innerText();
  await page.goto('/#/accounts');
  await expect(main.getByText(/Inclui R\$\s*200\.000,00 em bens/)).toBeVisible({ timeout: 20_000 });
  await expect(main.getByText('Patrimônio Líquido').locator('..').locator('p').nth(1)).toHaveText(netWorth);

  await page.goto('/#/patrimonio');
  await main.getByRole('button', { name: 'Editar Casa fictícia' }).click();
  await page.getByRole('dialog').getByLabel('Quanto vale hoje (R$)').fill('210.000,00');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar bem' }).click();
  await expect(main.getByRole('listitem').getByText(/210\.000,00/)).toBeVisible();

  await main.getByRole('button', { name: 'Excluir Casa fictícia' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir bem' }).click();
  await expect(main.getByText(/Nenhum bem cadastrado/)).toBeVisible();
});
