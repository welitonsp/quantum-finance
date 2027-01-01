// Compras: preço por kg, reabrir, remover, mês da lista e comparação de lojas. Dados fictícios.
import { expect, insert, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';

const SHOTS = process.env.QF_SHOTS;
const SIZES = [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const;

function item(id: string, productName: string, unit: string, quantity: string, unitCents: number, totalCents: number) {
  return {
    id, productName, unit, quantity, estimatedUnitPriceCents: unitCents, estimatedTotalCents: totalCents,
    checked: false, createdAt: '2026-01-01T00:00:00Z',
  };
}

test('lista por kg: o total sai da quantidade, desmarcar reabre e cada mês fica no seu', async ({ page, account }) => {
  const today = monthDate(1);
  const month = today.slice(0, 7);
  const [year, number] = month.split('-').map(Number) as [number, number];
  const nextMonth = number === 12 ? `${year + 1}-01-10` : `${year}-${String(number + 1).padStart(2, '0')}-10`;
  await account.seedTransactions([{ description: 'MERCADO FICTICIO', value_cents: 80000, date: today, category: 'Alimentação' }]);
  await insert('budgets', [{ user_id: account.id, category: 'Alimentação', target_cents: 100000, month }]);
  await insert('shopping_lists', [
    {
      user_id: account.id, name: 'Feira', estimated_total_cents: 3500, status: 'open',
      items: [item('banana', 'Banana', 'kg', '3', 500, 1500), item('arroz', 'Arroz', 'un', '1', 2000, 2000)],
    },
    {
      user_id: account.id, name: 'Mes que vem', scheduled_date: nextMonth, estimated_total_cents: 25000, status: 'open',
      items: [item('cafe', 'Café', 'un', '1', 25000, 25000)],
    },
  ]);
  const price = { user_id: account.id, product_name: 'banana', quantity: '1', observed_at: '2026-01-05' };
  await insert('price_observations', [
    { ...price, store: 'Mercado Alfa', unit: 'kg', unit_price_cents: 500 },
    { ...price, store: 'Mercado Beta', unit: 'un', unit_price_cents: 120 },
  ]);

  await page.goto('/#/shopping');
  await dismissOnboardingIfPresent(page);
  const main = page.getByRole('main');
  await expect(main.getByTestId('orcamento-listas')).toContainText(/deste mês somam R\$\s*35,00; com elas, sobram R\$\s*165,00/);
  await expect(main.getByTestId('orcamento-listas-fora')).toContainText(/R\$\s*250,00 em listas dos próximos meses/);
  for (const [name, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    expect((await measureWidth(page)).overflow, name).toBeLessThanOrEqual(1);
    if (SHOTS) { await main.getByTestId('orcamento-mercado').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/compras-${name}.png` }); }
  }

  await main.getByRole('button', { name: 'Abrir lista Feira' }).click();
  await expect(main.getByText(/Mais barato que você pagou: R\$\s*5,00\/kg em Mercado Alfa/)).toBeVisible();
  await expect(main.getByText(/Mercado Beta/)).toHaveCount(0);
  await main.getByLabel('Preço por kg').fill('4,50');
  await expect(main.getByText(/total R\$\s*13,50/)).toBeVisible();
  for (const [name, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    expect((await measureWidth(page)).overflow, name).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/lista-${name}.png` });
  }

  const feira = async () => (await account.rows('shopping_lists')).find(row => row.name === 'Feira');
  const banana = main.getByRole('button', { name: 'Comprado: Banana' });
  await banana.click();
  await expect(banana).toHaveAttribute('aria-pressed', 'true');
  await expect(main.getByText(/vs estimado \(1 de 1 comprado com preço\)/)).toBeVisible();
  expect(await feira()).toMatchObject({ status: 'in_progress', actual_total_cents: 1350 });

  await main.getByRole('button', { name: 'Comprado: Arroz' }).click();
  await expect(main.getByText('Concluída', { exact: true })).toBeVisible();
  await main.getByRole('button', { name: 'Comprado: Arroz' }).click();
  await expect(main.getByText('Em andamento', { exact: true })).toBeVisible();

  await main.getByRole('button', { name: 'Remover Banana' }).click();
  await expect(banana).toHaveCount(0);
  expect(await feira()).toMatchObject({ status: 'open', actual_total_cents: null, estimated_total_cents: 2000 });
});

test('preço estimado com loja fica na lista e não vira preço pago', async ({ page, account }) => {
  await account.seedTransactions([{ description: 'MERCADO FICTICIO', value_cents: 1000, date: monthDate(1) }]);
  await page.goto('/#/shopping');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('main').getByRole('button', { name: 'Nova lista', exact: true }).click();
  await page.getByPlaceholder('Ex: Mercado semanal').fill('Semana');
  await page.getByPlaceholder('Nome do produto *').fill('Leite');
  await page.getByPlaceholder('Loja').fill('Mercado Alfa');
  await page.getByPlaceholder('R$ unit.').fill('5,00');
  await page.getByRole('button', { name: 'Adicionar à lista' }).click();
  await page.getByRole('button', { name: 'Criar lista', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Abrir lista Semana' })).toBeVisible();
  await expect.poll(async () => (await account.rows('shopping_lists'))[0]?.estimated_total_cents).toBe(500);
  expect(await account.rows('price_observations')).toEqual([]);
});

test('dois aparelhos na mesma lista: nenhuma marca apaga a outra', async ({ page, browser, account }) => {
  await account.seedTransactions([{ description: 'MERCADO FICTICIO', value_cents: 1000, date: monthDate(1) }]);
  await insert('shopping_lists', [{
    user_id: account.id, name: 'Feira', estimated_total_cents: 3500, status: 'open',
    items: [item('banana', 'Banana', 'un', '3', 500, 1500), item('arroz', 'Arroz', 'un', '1', 2000, 2000)],
  }]);
  const other = await (await browser.newContext({ storageState: await account.storageState() })).newPage();
  for (const device of [page, other]) {
    await device.goto('/#/shopping');
    await dismissOnboardingIfPresent(device);
    await device.getByRole('button', { name: 'Abrir lista Feira' }).click();
  }

  // A gravação do primeiro aparelho fica presa no caminho até o segundo terminar a dele.
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  let writes = 0;
  await page.route('**/rest/v1/shopping_lists*', async route => {
    if (route.request().method() === 'PATCH' && ++writes === 1) await held;
    await route.continue();
  });
  const banana = page.getByRole('button', { name: 'Comprado: Banana' });
  await page.getByLabel('Preço por un').first().fill('4,00');
  await banana.click();
  await expect.poll(() => writes).toBe(1);
  await other.getByLabel('Preço por un').last().fill('19,00');
  await other.getByRole('button', { name: 'Comprado: Arroz' }).click();
  await expect.poll(async () => (await account.rows('shopping_lists'))[0]?.actual_total_cents).toBe(1900);
  release();

  await expect.poll(async () => (await account.rows('shopping_lists'))[0]).toMatchObject({ status: 'done', actual_total_cents: 3100 });
  expect(writes).toBe(2);
  for (const device of [page, other]) await expect(device.getByText('Concluída', { exact: true })).toBeVisible();
  await other.context().close();
});
