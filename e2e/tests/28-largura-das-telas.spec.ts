// Toda tela ocupa a largura do celular, do notebook e do computador. Dados fictícios.
import { expect, mockAi, monthDate, test, type SeedTransaction, type TestAccount } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';
import type { Page } from '@playwright/test';

const SHOTS = process.env.QF_SHOTS;

const PAGES = [
  'dashboard', 'hoje-metas', 'hoje-saude', 'hoje-projecoes', 'history', 'accounts', 'cards', 'gastos', 'contas-a-pagar', 'meses',
  'patrimonio', 'investimentos', 'planning', 'debts', 'gemelo', 'simulation', 'purchase-simulator',
  'reports', 'timeline', 'calendar', 'remuneracao', 'remuneracao-anual', 'ir', 'shopping', 'shared-finance',
  'copilot', 'quantum', 'anti-tarifa', 'cofre', 'cofre-ia', 'cofre-privacidade',
];

async function seedEverything(account: TestAccount) {
  const [bank, savings, fund] = await Promise.all([
    account.seedAccount('Banco Aurora'), account.seedAccount('Poupança Aurora', 'poupanca'), account.seedAccount('Fundo Horizonte', 'investimento'),
  ]);
  const cards = await account.seed('credit_cards', [
    { name: 'Cartão Aurora', limit_cents: 1_200_000, closing_day: 28, due_day: 5 },
    { name: 'Cartão Serra', limit_cents: 400_000, closing_day: 10, due_day: 17 },
  ]);
  const card = String(cards[0]!.id);
  const rows: SeedTransaction[] = [];
  for (let back = 0; back < 8; back++) {
    const day = (d: number) => monthDate(back === 0 ? 1 : d, -back);
    const buy = (description: string, category: string, value_cents: number, d: number) =>
      rows.push({ description, category, value_cents: value_cents + back * 1_300, date: day(d), card_id: card });
    buy('SUPERMERCADO SOL', 'Alimentação', 92_000, 3);
    buy('LANCHONETE LUA', 'Alimentação', 21_500, 6);
    buy('ESCOLA MAR', 'Educação', 118_000, 8);
    buy('POSTO CAMPO', 'Transporte', 46_000, 11);
    buy('FARMACIA VALE', 'Saúde', 18_900, 14);
    buy('STREAMING NUVEM', 'Assinaturas', 3_990, 15);
    buy('LOJA MONTE', 'Vestuário', 27_400, 19);
    buy('CINEMA ESTRELA', 'Lazer', 9_800, 22);
    rows.push(
      { description: 'SALARIO EMPRESA MODELO', category: 'Salário', value_cents: 890_000, date: day(5), type: 'entrada', account_id: bank },
      { description: 'ALUGUEL', category: 'Moradia', value_cents: 210_000, date: day(7), account_id: bank },
      { description: 'ENERGIA', category: 'Moradia', value_cents: 24_300 + back * 900, date: day(12), account_id: bank },
      { description: 'RENDIMENTO', category: 'Investimento', value_cents: 4_200, date: day(20), type: 'entrada', account_id: savings },
    );
  }
  const bill = (description: string, value_cents: number, due_day: number, category = 'Moradia') =>
    ({ description, value_cents, category, type: 'saida', frequency: 'mensal', due_day, start_date: monthDate(due_day, -2), auto_post: false });
  await Promise.all([
    account.seedTransactions(rows),
    account.seed('recurring_tasks', [bill('Condomínio', 48_000, 10), bill('Internet', 11_990, 15), bill('Escola', 118_000, 28, 'Educação')]),
    account.seed('debts', [
      { name: 'Financiamento do carro', creditor: 'Banco Aurora', total_cents: 4_800_000, remaining_cents: 3_100_000, interest_rate: 0.0149, installments: 48, paid_installments: 17, due_day_of_month: 12, start_date: monthDate(1, -17), category: 'financiamento' },
      { name: 'Empréstimo pessoal', creditor: 'Banco Serra', total_cents: 900_000, remaining_cents: 420_000, interest_rate: 0.0235, installments: 24, paid_installments: 13, due_day_of_month: 20, start_date: monthDate(1, -13), category: 'emprestimo' },
    ]),
    account.seed('assets', [
      { name: 'Apartamento fictício', kind: 'imovel', value_cents: 32_000_000, valued_on: monthDate() },
      { name: 'Carro fictício', kind: 'veiculo', value_cents: 5_400_000, valued_on: monthDate() },
    ]),
    account.seed('goals', [
      { name: 'Reserva de emergência', target_cents: 3_000_000, current_cents: 1_250_000, deadline: monthDate(1, 14) },
      { name: 'Viagem', target_cents: 800_000, current_cents: 310_000, deadline: monthDate(1, 7) },
    ]),
    account.seed('budgets', [['Alimentação', 150_000], ['Transporte', 60_000], ['Lazer', 30_000]].map(([category, target_cents]) =>
      ({ category, target_cents, month: monthDate().slice(0, 7) }))),
    account.seed('account_reconciliations', [3, 2, 1].map(back => ({
      account_id: fund, month: monthDate(1, -back).slice(0, 7), reference_date: monthDate(0, 1 - back),
      statement_cents: 1_500_000 - back * 12_000, computed_cents: 1_400_000,
    }))),
    account.seed('shopping_lists', ['Compra do mês', 'Feira', 'Farmácia', 'Churrasco'].map((name, i) =>
      ({ name, scheduled_date: monthDate(1, 1), estimated_total_cents: 18_000 * (i + 1),
        items: [{ id: `item-${i}`, productName: 'Arroz', quantity: '1', unit: 'kg', estimatedUnitPriceCents: 2_000, estimatedTotalCents: 2_000, checked: false, createdAt: `${monthDate()}T12:00:00Z` }] }))),
    account.setAiConsent(true),
  ]);
}

/** Folha de pagamento salva, respondida no lugar do banco. */
async function savedPayroll(page: Page) {
  const record = (id: string, back: number, gross: number, withheld: number) => ({
    id, source_id: 'fonte', source: { label: 'Fonte Fictícia' }, competence: monthDate(1, -back), revision: 1,
    gross_cents: gross, withheld_cents: withheld, net_cents: gross - withheld,
  });
  const records = [record('nova', 0, 570_000, 100_000), record('antiga', 1, 500_000, 130_000)];
  const line = (record_id: string, line_no: number, label: string, nature: string, amount_cents: number) =>
    ({ record_id, line_no, code: `10000${line_no}`, label, nature, amount_cents });
  const entries = [
    line('nova', 1, 'VENCIMENTO', 'earning', 520_000), line('nova', 2, 'HORA EXTRA', 'earning', 50_000), line('nova', 3, 'PREVIDENCIA', 'withholding', 100_000),
    line('antiga', 1, 'VENCIMENTO', 'earning', 500_000), line('antiga', 2, 'PREVIDENCIA', 'withholding', 130_000),
  ];
  const reply = (rows: unknown[]) => ({
    json: rows,
    headers: { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0', 'access-control-expose-headers': 'content-range', 'access-control-allow-origin': '*' },
  });
  await page.route(/\/rest\/v1\/payroll_monthly_records/, route => route.fulfill(reply(records)));
  await page.route(/\/rest\/v1\/payroll_rubric_entries/, route => {
    const url = decodeURIComponent(route.request().url());
    return route.fulfill(reply(entries.filter(entry => new RegExp(`\\b${entry.record_id}\\b`).test(url))));
  });
}

async function open(page: Page, name: string) {
  await page.goto(name === 'dashboard' ? '/#/dashboard' : `/#/${name === 'gastos' ? 'cards' : name === 'meses' ? 'contas-a-pagar' : name}`);
  if (name === 'gastos') await page.getByRole('tab', { name: 'Gastos' }).click();
  if (name === 'meses') await page.getByRole('button', { name: 'Mês a mês' }).click();
  const main = page.getByRole('main');
  await expect(main.locator('[aria-busy="true"], .animate-spin, div.animate-pulse:empty')).toHaveCount(0, { timeout: 20_000 });
  // Espera a tela parar de crescer (dados e blocos carregados sob demanda).
  let before = -1;
  await expect.poll(async () => {
    const now = await main.evaluate(el => el.scrollHeight);
    const stable = now === before;
    before = now;
    return stable;
  }, { intervals: [350] }).toBe(true);
}

for (const [device, width, height] of [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const) {
  test(`todas as telas ocupam a largura do ${device}`, async ({ page, account }) => {
    test.setTimeout(180_000);
    await seedEverything(account);
    await savedPayroll(page);
    await mockAi(page, () => 'Resposta fictícia.');
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    for (const name of PAGES) {
      await open(page, name);
      const report = await measureWidth(page);
      // Registra a primeira dobra das três telas da Remuneração usando somente a conta fictícia.
      if (['remuneracao', 'remuneracao-anual', 'ir'].includes(name)) {
        await test.info().attach(`${name}-${device}`, {
          body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png',
        });
      }
      if (process.env.QF_AUDIT) console.log(device, name, JSON.stringify(report));
      if (SHOTS) {
        const full = await page.getByRole('main').evaluate(el => el.scrollHeight - el.clientHeight);
        await page.setViewportSize({ width, height: Math.min(6000, height + full) });
        await page.screenshot({ path: `${SHOTS}/${name}-${device}.png` });
        await page.setViewportSize({ width, height });
      }
      if (process.env.QF_AUDIT) continue;
      expect.soft(report.overflow, `${name}: conteúdo para fora da tela`).toBeLessThanOrEqual(1);
      expect.soft(report.gaps, `${name}: espaço vazio ao lado dos cartões`).toEqual([]);
      expect.soft(report.emptyColumns, `${name}: grade com coluna vazia`).toEqual([]);
    }
  });
}
