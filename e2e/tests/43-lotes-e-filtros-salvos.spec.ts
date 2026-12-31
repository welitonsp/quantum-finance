// Movimentações: exclusão grande que para no meio, desfazer a categoria com dívida e filtros salvos. Dados fictícios.
import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';

const SHOTS = process.env.QF_SHOTS;
const SIZES = [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const;

test('exclusão grande que falha no segundo bloco: a tela mostra só o que saiu, e repetir termina', async ({ page, account }) => {
  await account.seedTransactions(Array.from({ length: 450 }, (_, i) => ({
    description: `LOTE FICTICIO ${String(i).padStart(3, '0')}`, value_cents: 100, date: monthDate(1),
  })));
  let writes = 0;
  await page.route('**/rest/v1/transactions?*', async route => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    writes += 1;
    if (writes !== 2) return route.fallback();
    return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'recusado' }) });
  });
  await page.goto('/#/history');
  await dismissOnboardingIfPresent(page);
  const main = page.getByRole('main');
  const totals = main.getByRole('region', { name: /^(Resumo do período|Resultado do filtro)$/ });
  await main.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }).fill('LOTE');
  await expect(totals).toContainText('450');
  const removeAll = async () => {
    await main.getByRole('button', { name: 'Marcar todos os resultados' }).click();
    await main.getByRole('button', { name: /^Apagar \d+$/ }).click();
    await page.getByRole('button', { name: /^(Confirmar Apagar|Apagar TUDO)/ }).click();
  };

  await removeAll();
  await expect(page.getByText('200 de 450 lançamentos foram excluídos. Os outros 250 continuam na lista: tente de novo.')).toBeVisible();
  expect(await account.countTransactions()).toBe(250);
  await expect(totals).toContainText('R$ 250,00');

  await removeAll();
  await expect(page.getByText('250 lançamentos excluídos.')).toBeVisible();
  expect(await account.countTransactions()).toBe(0);
});

for (const [device, width, height] of SIZES) {
  test(`desfazer a categoria pergunta sobre a dívida (${device})`, async ({ page, account }) => {
    await account.seedAccount('Banco Aurora');
    await account.seed('debts', [{
      name: 'Empréstimo Fulana', creditor: 'Fulana', total_cents: 500_000, remaining_cents: 300_000, interest_rate: 0, installments: 20,
      paid_installments: 8, category: 'emprestimo', fixed_payment_cents: 25_000, amortization: 'price', monthly_fee_cents: 0,
      due_day_of_month: 1, start_date: '2024-01-10', created_at: '2024-01-10T12:00:00Z',
    }]);
    await account.seedTransactions([{ description: 'PIX FULANA', value_cents: 25_000, date: new Date().toLocaleDateString('sv-SE'), category: 'Diversos' }]);
    const remaining = async () => (await account.rows('debts'))[0]?.remaining_cents;
    const category = async () => (await account.rows('transactions'))[0]?.category;
    await page.setViewportSize({ width, height });
    await page.goto('/#/history');
    await dismissOnboardingIfPresent(page);
    const main = page.getByRole('main');
    await main.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }).fill('PIX');
    await main.getByRole('button', { name: 'Marcar todos os resultados' }).click();
    await main.getByRole('button', { name: 'Re-categorizar' }).click();
    await main.getByRole('combobox', { name: 'Selecionar nova categoria' }).selectOption('Empréstimos');
    await main.getByLabel('É pagamento de financiamento ou empréstimo?').selectOption({ label: 'Empréstimo Fulana' });
    await main.getByRole('button', { name: 'Aplicar', exact: true }).click();
    await expect.poll(remaining).toBe(275_000);

    await page.getByRole('button', { name: 'DESFAZER', exact: true }).click();
    const notice = page.getByText('A categoria voltou. O pagamento continua abatido em Empréstimo Fulana.');
    await expect(notice).toBeVisible();
    expect(await category()).toBe('Diversos');
    expect(await remaining()).toBe(275_000);
    expect((await measureWidth(page)).overflow).toBeLessThanOrEqual(1);
    if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/desfazer-${device}.png` }); }
    await page.getByRole('button', { name: 'Desfazer na dívida' }).click();
    await expect.poll(remaining).toBe(300_000);
    expect(await category()).toBe('Diversos');
  });

  test(`filtro salvo continua ao reabrir o app (${device})`, async ({ page, account }) => {
    await account.seedTransactions([
      { description: 'SALARIO FICTICIO', value_cents: 500_000, date: monthDate(1), type: 'entrada', category: 'Salário' },
      { description: 'PADARIA AURORA', value_cents: 1_890, date: monthDate(1) },
    ]);
    await page.setViewportSize({ width, height });
    await page.goto('/#/history');
    await dismissOnboardingIfPresent(page);
    const main = page.getByRole('main');
    if (width < 768) await main.getByRole('button', { name: /^Filtros/ }).click();
    await main.getByRole('group', { name: 'Tipo de movimentação' }).getByRole('button', { name: /Entradas/ }).click();
    await main.getByRole('button', { name: 'Salvar este filtro' }).click();
    await page.reload();
    await expect(main.getByText('PADARIA AURORA')).toBeVisible();
    await main.getByRole('button', { name: 'Usar filtro salvo: ↑ Entradas' }).click();
    await expect(main.getByText('PADARIA AURORA')).toHaveCount(0);
    await expect(main.getByText('SALARIO FICTICIO').first()).toBeVisible();
    await main.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }).fill('SALARIO');
    await expect(main.getByRole('button', { name: 'Salvar este filtro até fechar o app' })).toBeVisible();
    expect((await measureWidth(page)).overflow).toBeLessThanOrEqual(1);
    if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/filtros-${device}.png` }); }
  });
}

test('desfazer não passa por cima de outro aparelho, e o lote só conta o que mudou', async ({ page, account }) => {
  await account.seedTransactions(['A', 'B', 'C'].map(name => ({ description: `COMPRA ${name}`, value_cents: 1_000, date: monthDate(1), category: 'Diversos' })));
  // Sem tempo real a tela não sabe do outro aparelho: é o intervalo em que o erro acontecia.
  await page.routeWebSocket(/\/realtime\//, () => undefined);
  await page.goto('/#/history');
  await dismissOnboardingIfPresent(page);
  const main = page.getByRole('main');
  await main.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }).fill('COMPRA');
  await main.getByRole('button', { name: 'Marcar todos os resultados' }).click();
  await main.getByRole('button', { name: 'Re-categorizar' }).click();
  await main.getByRole('combobox', { name: 'Selecionar nova categoria' }).selectOption('Lazer');
  await account.updateTransaction('COMPRA A', { deleted_at: new Date().toISOString() });
  await main.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(page.getByText('2 transações → Lazer · 1 já tinha sido excluída')).toBeVisible();
  await account.updateTransaction('COMPRA B', { category: 'Saúde' });
  await page.getByRole('button', { name: 'DESFAZER', exact: true }).click();
  await expect(page.getByText('A categoria voltou em 1 de 2 lançamentos. 1 mudou depois ou foi excluído e ficou como está.')).toBeVisible();
  const after = Object.fromEntries((await account.rows('transactions')).map(r => [r.description, r.category]));
  expect(after).toMatchObject({ 'COMPRA B': 'Saúde', 'COMPRA C': 'Diversos' });
});

test('detalhes abertos no celular não passam para outro lançamento quando a lista muda', async ({ page, account }) => {
  await account.seedTransactions(Array.from({ length: 240 }, (_, i) => ({
    description: `${i % 2 ? 'PADARIA' : 'MERCADO'} ${String(i).padStart(3, '0')}`, value_cents: 100, date: monthDate(1),
  })));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/history');
  await dismissOnboardingIfPresent(page);
  const main = page.getByRole('main');
  const search = main.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' });
  await search.fill('MERCADO');
  await expect(main.getByRole('button', { name: /^Mostrar detalhes de PADARIA/ })).toHaveCount(0);
  await main.getByRole('button', { name: /^Mostrar detalhes de MERCADO/ }).first().click();
  await expect(main.getByRole('button', { name: /^Ocultar detalhes/ })).toHaveCount(1);
  await search.fill('PADARIA');
  await expect(main.getByRole('button', { name: /^Mostrar detalhes de PADARIA/ }).first()).toBeVisible();
  await expect(main.getByRole('button', { name: /^Ocultar detalhes/ })).toHaveCount(0);
});
