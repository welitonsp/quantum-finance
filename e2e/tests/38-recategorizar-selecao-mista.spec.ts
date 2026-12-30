// Re-categorizar entradas e saídas juntas: todas as categorias aparecem e cada uma só entra no tipo dela. Dados fictícios.
import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';

const SHOTS = process.env.QF_SHOTS;

for (const [device, width, height] of [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const) {
  test(`seleção mista oferece todas as categorias (${device})`, async ({ page, account }) => {
    await account.seedTransactions([
      { description: 'PIX TRANSF LIA 01', value_cents: 25_000, date: monthDate(1), category: 'Diversos' },
      { description: 'PIX TRANSF LIA 02', value_cents: 58_500, date: monthDate(1), category: 'Diversos' },
      { description: 'PIX RECEBIDO LIA', value_cents: 14_000, date: monthDate(1), type: 'entrada', category: 'Diversos' },
    ]);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/history');
    await dismissOnboardingIfPresent(page);
    const main = page.getByRole('main');
    await main.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }).fill('LIA');
    await main.getByRole('button', { name: 'Marcar todos os resultados' }).click();
    await main.getByRole('button', { name: 'Re-categorizar' }).click();

    const select = main.getByRole('combobox', { name: 'Selecionar nova categoria' });
    for (const name of ['Moradia', 'Farmácia', 'Reembolso', 'Diversos']) {
      await expect(select.getByRole('option', { name, exact: true })).toHaveCount(1);
    }
    await select.selectOption('Farmácia');
    await expect(main.getByText(/«Farmácia» é categoria de despesa: vai só para as 2 saídas\./)).toBeVisible();
    const report = await measureWidth(page);
    expect(report.overflow).toBeLessThanOrEqual(1);
    if (SHOTS) {
      await select.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/${device}.png`, animations: 'disabled' });
    }
    await main.getByRole('button', { name: 'Aplicar em 2', exact: true }).click();

    // A entrada segue selecionada, agora só com as categorias dela.
    await expect(main.getByRole('button', { name: 'Apagar 1', exact: true })).toBeVisible();
    await expect(select.getByRole('option', { name: 'Farmácia', exact: true })).toHaveCount(0);
    await select.selectOption('Reembolso');
    await main.getByRole('button', { name: 'Aplicar', exact: true }).click();

    await expect.poll(async () => (await account.rows('transactions'))
      .map(row => `${String(row.description)}: ${String(row.category)}`).sort()).toEqual([
      'PIX RECEBIDO LIA: Reembolso', 'PIX TRANSF LIA 01: Farmácia', 'PIX TRANSF LIA 02: Farmácia',
    ]);
  });
}
