import { expect, monthDate, test, type TestAccount } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import type { Page } from '@playwright/test';

/** H0.1c: um toque no olho esconde os valores em todas as telas, sem fechar nenhuma. */

const PAGES = [
  'dashboard', 'hoje-metas', 'hoje-saude', 'hoje-projecoes', 'history', 'accounts', 'cards', 'contas-a-pagar',
  'copilot', 'anti-tarifa', 'reports', 'timeline', 'calendar', 'remuneracao', 'remuneracao-anual', 'ir',
  'planning', 'debts', 'gemelo', 'simulation', 'purchase-simulator', 'shared-finance', 'shopping', 'patrimonio', 'investimentos',
];

async function seedMoney(account: TestAccount) {
  await account.setAiConsent(true);
  const [bank] = await account.seed('accounts', [
    { name: 'Conta fictícia', type: 'corrente', balance_cents: 812345 },
    { name: 'Reserva fictícia', type: 'poupanca', balance_cents: 456789 },
  ]);
  const [card] = await account.seed('credit_cards', [{ name: 'Cartão fictício', limit_cents: 987654, closing_day: 28, due_day: 10 }]);
  const account_id = bank!.id as string;
  await account.seedTransactions([-3, -2, -1, 0].flatMap(month => [
    { description: 'Salário fictício', type: 'entrada' as const, category: 'Salário', value_cents: 734567, date: monthDate(1, month), account_id },
    { description: 'Mercado fictício', category: 'Alimentação', value_cents: 123456, date: monthDate(1, month), account_id },
    { description: 'Tarifa pacote serviços', category: 'Tarifas Bancárias', value_cents: 4567, date: monthDate(1, month), account_id },
    { description: 'Compra no cartão', category: 'Lazer', value_cents: 34567, date: monthDate(1, month), card_id: card!.id as string },
  ]));
  const [fund] = await account.seed('accounts', [{ name: 'Fundo fictício', type: 'investimento', balance_cents: 490123, opening_date: monthDate(0, -2) }]);
  await account.seed('account_reconciliations', [[-1, 501234], [0, 512345]].map(([offset, statement_cents]) => {
    const reference_date = monthDate(0, offset);
    return { account_id: fund!.id as string, month: reference_date.slice(0, 7), reference_date, statement_cents, computed_cents: 0 };
  }));
  const month = monthDate().slice(0, 7);
  await account.seed('budgets', [{ category: 'Alimentação', month, target_cents: 150075 }]);
  await account.seed('goals', [{ name: 'Viagem fictícia', target_cents: 654321, current_cents: 234567, deadline: monthDate(1, 8) }]);
  await account.seed('debts', [{
    name: 'Empréstimo fictício', total_cents: 543210, remaining_cents: 321098, interest_rate: 0.0185,
    installments: 12, paid_installments: 4, due_day_of_month: 12, start_date: monthDate(1, -4), category: 'emprestimo',
  }]);
  await account.seed('assets', [{ name: 'Casa fictícia', kind: 'imovel', value_cents: 23456789, valued_on: monthDate() }]);
  await account.seed('recurring_tasks', [{
    description: 'Aluguel fictício', value_cents: 178900, category: 'Moradia', type: 'saida', frequency: 'mensal',
    due_day: 20, start_date: monthDate(20), auto_post: false,
  }]);
  await account.seed('shopping_lists', [{ name: 'Lista fictícia', estimated_total_cents: 23456 }]);
}

/** Tudo que ainda mostra dinheiro: texto, rótulos e campos preenchidos sem bolinhas. */
const exposed = (page: Page) => page.evaluate(() => {
  const money = /R\$\s*[-−]?\s*\d|\d[.,]\d{2}(?![\d.,/]|\s?%)|\d\s*(mil\s+)?reais/;
  const found: string[] = [];
  const main = document.body;
  for (const el of main.querySelectorAll<HTMLElement>('*')) {
    if (['SCRIPT', 'STYLE'].includes(el.tagName)) continue;
    // Os filhos de texto juntos: `R$ {valor}` são dois nós.
    const own = [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.nodeValue).join('');
    if (money.test(own)) found.push(own);
    for (const name of ['aria-label', 'aria-valuetext', 'aria-description', 'title', 'alt', 'placeholder']) {
      const value = el.getAttribute(name);
      if (name === 'placeholder' && !/[1-9]/.test(value ?? '')) continue;
      if (value && money.test(value)) found.push(`${name}: ${value}`);
    }
    if (el instanceof HTMLInputElement && el.checkVisibility() && /\d[.,]\d{2}$/.test(el.value)
      && getComputedStyle(el).getPropertyValue('-webkit-text-security') !== 'disc') found.push(`campo: ${el.value}`);
  }
  // Símbolo e número em elementos vizinhos.
  const all = main.innerText.match(/R\$\s*[-−]?\s*\d[\d.,]*/g) ?? [];
  return [...found, ...all];
});

/** Espera a tela parar de mudar: sem isso a varredura poderia olhar um «Carregando». */
async function settled(page: Page) {
  let last = '';
  await expect.poll(async () => {
    const now = await page.getByRole('main').innerText();
    const same = now === last && !/Carregando|Verificando/.test(now);
    last = now;
    return same;
  }, { intervals: [350], timeout: 15_000 }).toBe(true);
}

for (const width of [390, 1440]) {
  test(`nenhuma tela mostra dinheiro com os valores escondidos a ${width}px`, async ({ page, account }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedMoney(account);
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    const main = page.getByRole('main');
    await expect(main).toContainText(/R\$\s*\d/);

    await page.getByRole('banner').getByRole('button', { name: 'Esconder valores', exact: true }).click();
    const masked: string[] = [];
    for (const id of PAGES) {
      await page.evaluate(hash => { window.location.hash = hash; }, id === 'dashboard' ? '#/dashboard' : `#/${id}`);
      await settled(page);
      for (const summary of await main.locator('details:not([open]) > summary').all()) {
        if (await summary.isVisible()) await summary.click();
      }
      expect.soft(await exposed(page), id).toEqual([]);
      await expect(main.getByText(/Indisponível com os valores escondidos/), id).toHaveCount(0);
      if ((await main.innerText()).includes('R$ ••••')) masked.push(id);
      if (process.env.QF_SHOTS) await page.screenshot({ path: `${process.env.QF_SHOTS}/${width}-${id}.png` });
    }
    // Garante que as telas tinham mesmo valores para esconder.
    expect(masked.length).toBeGreaterThanOrEqual(14);

    // Recarregar mantém escondido; o segundo toque devolve os valores.
    await page.goto('/#/accounts');
    await page.reload();
    await expect(main).toContainText('R$ ••••');
    expect(await exposed(page)).toEqual([]);
    await page.getByRole('banner').getByRole('button', { name: 'Mostrar valores', exact: true }).click();
    await expect(main).toContainText(/R\$\s*\d/);
    await expect(main).not.toContainText('••••');
  });
}

test('editar com os valores escondidos não grava a máscara nem muda o valor', async ({ page, account }) => {
  await account.seedTransactions([{ description: 'Compra fictícia', value_cents: 123456, date: monthDate() }]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/history');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('banner').getByRole('button', { name: 'Esconder valores', exact: true }).click();
  await page.getByRole('main').getByRole('button', { name: /^Editar.*Compra fictícia/ }).first().click();
  const value = page.locator('input[name="value"]');
  await expect(value).toHaveCSS('-webkit-text-security', 'disc');
  await page.locator('input[name="description"]').fill('Compra renomeada');
  await page.locator('form').filter({ has: value }).locator('button[type="submit"]').click();
  await expect.poll(async () => (await account.rows('transactions')).map(t => [t.description, t.value_cents]))
    .toEqual([['Compra renomeada', 123456]]);
});
