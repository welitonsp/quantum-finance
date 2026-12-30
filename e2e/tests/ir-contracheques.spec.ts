import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import type { Page } from '@playwright/test';

async function payroll(page: Page) {
  const record = (id: string, competence: string, revision: number, salary: number) => ({
    id, competence, revision, source_id: 'fonte', source: { label: 'Fonte de teste' },
    gross_cents: salary + 50000, withheld_cents: 95000, net_cents: salary - 45000,
  });
  const records = [record('jan', '2026-01-01', 1, 600000)];
  const reply = (json: unknown[]) => ({ json, headers: {
    'content-range': json.length ? '0-' + (json.length - 1) + '/' + json.length : '*/0',
    'access-control-expose-headers': 'content-range', 'access-control-allow-origin': '*',
  } });
  await page.route('**/rest/v1/payroll_monthly_records?*', route => route.fulfill(reply(records)));
  await page.route('**/rest/v1/payroll_rubric_entries?*', route => {
    const ids = new URL(route.request().url()).searchParams.get('record_id') ?? '';
    const entries = records.filter(row => ids.includes(row.id)).flatMap(row =>
      ['Subsídio', 'AC4', 'IRRF', 'IPASGO', row.id === 'jan' ? 'S.P.S.M. GO' : 'CONTRIBUICAO PENSAO E INATIVIDADE'].map((label, i) => ({
        label, record_id: row.id, line_no: i + 1, code: String(i + 1),
        nature: i < 2 ? 'earning' : 'withholding',
        amount_cents: [row.gross_cents - 50000, 50000, 30000, 5000, 60000][i],
      })));
    return route.fulfill(reply(entries));
  });

  return () => records.push(record('corrigido', '2026-01-01', 2, 610000), record('fev', '2026-02-01', 1, 600000));
}

test('IR · reabrir a simulação incorpora um mês novo e a correção do anterior uma única vez', async ({ page }) => {
  const update = await payroll(page);
  await page.goto('/#/ir');
  await dismissOnboardingIfPresent(page);
  const income = page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)');
  await expect(income).toHaveValue('6.000,00');
  update();
  await page.reload();
  await expect(income).toHaveValue('12.100,00');
  await expect(page.getByLabel('Imposto retido na fonte (sem o do 13º)')).toHaveValue('600,00');
  await expect(page.getByLabel('Previdência oficial', { exact: true })).toHaveValue('1.200,00');
  await expect(page.getByLabel('Despesas médicas e plano de saúde', { exact: true })).toHaveValue('100,00');
  await page.getByText('Contracheques · 2 de 12 meses', { exact: false }).click();
  await expect(page.getByText('Rendimentos isentos ou não tributáveis', { exact: true })).toBeVisible();
  await expect(page.getByText('Restituição estimada', { exact: true })).toHaveCount(0);
  await income.fill('12.120,00');
  await page.getByRole('button', { name: 'Informe de movimentações' }).click();
  await page.getByRole('button', { name: 'Voltar à simulação anual' }).click();
  await expect(income).toHaveValue('12.120,00');
});

test('IR · separa a previdência da folha dos pagamentos do extrato', async ({ page, account }) => {
  await payroll(page);
  await account.seed('transactions', [
    { type: 'saida', category: 'Outros', description: 'SPSM', date: '2026-01-07', value_cents: 60000 },
    { type: 'saida', category: 'Outros', description: 'INSS', date: '2026-01-09', value_cents: 20000 },
    { type: 'saida', category: 'Outros', description: 'PGBL', date: '2026-01-10', value_cents: 30000 },
    { type: 'saida', category: 'Outros', description: 'DAS MEI INSS de dependente', date: '2026-01-12', value_cents: 9000 },
  ]);
  await page.goto('/#/ir');
  await dismissOnboardingIfPresent(page);
  const official = page.getByLabel('Previdência oficial', { exact: true });
  await expect(official).toHaveValue('600,00');
  await page.locator('summary').filter({ hasText: 'Conferir saúde e educação' }).click();
  await page.getByRole('button', { name: 'Só previdência (3)' }).click();
  await expect(page.getByLabel(/Conferência de DAS MEI/)).toHaveCount(0);
  await expect(page.getByLabel(/Condição do titular para deduzir/)).toHaveValue('unknown');
  for (const name of ['SPSM', 'INSS', 'PGBL']) {
    const row = page.locator('li').filter({ has: page.getByLabel(new RegExp('Conferência de ' + name + ' em')) });
    await row.locator('select').selectOption({ label: 'Titular' });
    const confirm = row.getByRole('checkbox');
    if (name === 'SPSM') await expect(confirm).toBeDisabled();
    else await confirm.check();
  }
  const totals = page.getByRole('status').filter({ hasText: 'Previdência na simulação' });
  await expect(totals).toContainText('800,00');
  await expect(totals).toContainText('300,00');
  await expect(official).toHaveValue('600,00');
});
