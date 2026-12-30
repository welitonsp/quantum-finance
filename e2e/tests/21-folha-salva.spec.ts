// Folha salva nas outras telas: referência, sem lançar nem somar. Dados fictícios.
import { expect, test } from '../helpers/app';
import type { Page } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

const SHOTS = process.env.QF_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

const now = new Date();
const competence = (back: number) => {
  const date = new Date(now.getFullYear(), now.getMonth() - back, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};
const month = (id: string, back: number, gross: number, withheld: number) => ({
  id, source_id: 'fonte', source: { label: 'Fonte Ficticia' }, competence: `${competence(back)}-01`, revision: 1,
  gross_cents: gross, withheld_cents: withheld, net_cents: gross - withheld,
});
const line = (record_id: string, line_no: number, code: string, label: string, nature: string, amount_cents: number) =>
  ({ record_id, line_no, code, label, nature, amount_cents });
const RECORDS = [month('nova', 0, 570_000, 100_000), month('antiga', 1, 500_000, 130_000)];
const ENTRIES = [
  line('nova', 1, '100001', 'VENCIMENTO FICTICIO', 'earning', 520_000), line('nova', 2, '100002', 'HORA EXTRA FICTICIA', 'earning', 50_000),
  line('nova', 3, '200001', 'PREVIDENCIA FICTICIA', 'withholding', 100_000),
  line('antiga', 1, '100001', 'VENCIMENTO FICTICIO', 'earning', 500_000), line('antiga', 2, '200001', 'PREVIDENCIA FICTICIA', 'withholding', 100_000),
  line('antiga', 3, '200002', 'EMPRESTIMO FICTICIO', 'withholding', 30_000),
];

async function savedPayroll(page: Page, records = RECORDS) {
  const reply = (rows: unknown[]) => ({
    status: 200, contentType: 'application/json', body: JSON.stringify(rows),
    headers: { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0', 'access-control-expose-headers': 'content-range', 'access-control-allow-origin': '*' },
  });
  await page.route(/\/rest\/v1\/payroll_monthly_records/, route => route.fulfill(reply(records)));
  await page.route(/\/rest\/v1\/payroll_rubric_entries/, route => {
    const ids = decodeURIComponent(route.request().url());
    return route.fulfill(reply(ENTRIES.filter(entry => new RegExp(`\\b${entry.record_id}\\b`).test(ids))));
  });
}

test('explica o líquido pelo histórico, abre o relatório do ano e mostra a folha em Planejamento', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await savedPayroll(page);
  await page.goto('/#/remuneracao');
  await dismissOnboardingIfPresent(page);
  const change = page.getByRole('region', { name: 'Por que o líquido mudou', exact: true });
  await expect(change).toContainText(/o líquido subiu R\$\s1\.000,00/);
  await expect(change).toContainText(/Remuneração fixa\s*\+R\$\s200,00/);
  await expect(change).toContainText(/Rendimentos variáveis\s*\+R\$\s500,00/);
  await expect(change).toContainText(/Menos descontos\s*\+R\$\s300,00/);
  await expect(change).toContainText('Deixou de ser descontado: EMPRESTIMO FICTICIO');
  await shot(page, 'contracheque');

  await page.goto('/#/remuneracao-anual');
  await page.getByRole('button', { name: /Consultar e baixar rubricas/ }).click();
  const report = page.getByRole('region', { name: 'Relatório de rubricas' });
  const download = page.waitForEvent('download');
  await report.getByRole('button', { name: 'Baixar CSV do recorte' }).click();
  expect((await download).suggestedFilename()).toMatch(/^quantum-rubricas-20\d\d\.csv$/);
  await shot(page, 'ficha');

  await page.goto('/#/planning');
  const card = page.getByRole('region', { name: 'Renda conferida na folha' });
  await expect(card).toContainText(/R\$\s4\.700,00/);
  await expect(card).toContainText('não muda saldo');
  await shot(page, 'planejamento');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('sem folha salva, Planejamento diz que não há base e não mostra zero', async ({ page }) => {
  await savedPayroll(page, []);
  await page.goto('/#/planning');
  await dismissOnboardingIfPresent(page);
  const card = page.getByRole('region', { name: 'Renda conferida na folha' });
  await expect(card).toContainText('Sem folha salva para usar como base');
  await expect(card).not.toContainText('R$');
});
