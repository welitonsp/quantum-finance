// Totais do filtro em Movimentações: grandes, em um lugar só e certos nos três tamanhos. Dados fictícios.
import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';

const SHOTS = process.env.QF_SHOTS;

for (const [device, width, height] of [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const) {
  test(`filtrar mostra os totais do que foi encontrado (${device})`, async ({ page, account }) => {
    await account.seedTransactions([
      { description: 'PIX TRANSF LIA 01', value_cents: 25_000, date: monthDate(1), category: 'Contas da Casa' },
      { description: 'PIX TRANSF LIA 02', value_cents: 558_500, date: monthDate(1, -1), category: 'Contas da Casa' },
      { description: 'PIX RECEBIDO LIA', value_cents: 14_000, date: monthDate(1, -1), type: 'entrada' },
      { description: 'SALARIO MODELO', value_cents: 9_890_000, date: monthDate(1, -1), type: 'entrada' },
      { description: 'ALUGUEL MODELO', value_cents: 2_100_000, date: monthDate(1, -1), category: 'Moradia' },
    ]);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/history');
    await dismissOnboardingIfPresent(page);
    const main = page.getByRole('main');
    await main.getByRole('group', { name: 'Período' }).getByRole('button', { name: 'Tudo', exact: true }).click();
    await expect(main.getByRole('region', { name: 'Resumo do período' })).toContainText('5 lançamentos');

    await main.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }).fill('LIA');
    const result = main.getByRole('region', { name: 'Resultado do filtro' });
    await expect(result).toContainText('3 lançamentos de 5 no período');
    await expect(result.getByText(/^R\$\s140,00$/)).toBeVisible();
    await expect(result.getByText(/^R\$\s5\.835,00$/)).toBeVisible();
    await expect(result.getByText(/^-R\$\s5\.695,00$/)).toBeVisible();
    await expect(main.getByRole('region', { name: 'Resumo do período' })).toHaveCount(0);
    const size = await result.getByText(/^R\$\s5\.835,00$/).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(width < 640 ? 18 : 24);
    // Os totais aparecem sem rolar a tela.
    await expect(result.getByText(/^-R\$\s5\.695,00$/)).toBeInViewport({ ratio: 1 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/filtro-${device}.png`, animations: 'disabled' });

    await main.getByRole('button', { name: 'Marcar todos os resultados' }).click();
    await expect(main.getByText(/^Entradas R\$\s140,00 · Saídas R\$\s5\.835,00 · Resultado -R\$\s5\.695,00$/)).toBeVisible();
    const report = await measureWidth(page);
    expect(report.overflow).toBeLessThanOrEqual(1);
    expect(report.gaps).toEqual([]);
    expect(report.emptyColumns).toEqual([]);
    await expect(main.getByRole('button', { name: 'Apagar 3', exact: true })).toBeInViewport();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/selecao-${device}.png`, animations: 'disabled', fullPage: true });
  });
}
