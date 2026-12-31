// Movimentações: a lista aparece sem rolar, nos três tamanhos. Dados fictícios.
import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';

const SHOTS = process.env.QF_SHOTS;

for (const [device, width, height] of [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const) {
  test(`o primeiro lançamento aparece sem rolar a tela (${device})`, async ({ page, account }) => {
    await account.seedTransactions([
      { description: 'SALARIO MODELO', value_cents: 500_000, date: monthDate(1), type: 'entrada', category: 'Salário' },
      { description: 'MERCADO MODELO', value_cents: 32_150, date: monthDate(1), category: 'Alimentação' },
      { description: 'LOJA SEM CATEGORIA', value_cents: 8_990, date: monthDate(1), category: 'Diversos' },
      { description: 'ALUGUEL MODELO', value_cents: 180_000, date: monthDate(1), category: 'Moradia' },
      { description: 'FARMACIA MODELO', value_cents: 4_580, date: monthDate(1), category: 'Saúde' },
    ]);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/history');
    await dismissOnboardingIfPresent(page);
    const main = page.getByRole('main');
    await expect(main.getByRole('region', { name: 'Resumo do período' })).toContainText('5 lançamentos');
    await expect(main.getByRole('button', { name: 'Abrir Revisar Diversos' })).toBeVisible();

    const first = main.getByRole('listitem').filter({ hasText: /MODELO|LOJA SEM/ }).first();
    if (SHOTS) {
      await page.screenshot({ path: `${SHOTS}/mov-${device}.png`, animations: 'disabled' });
      console.info(device, await first.boundingBox());
    }
    const row = await first.boundingBox();
    // No celular a barra de baixo cobre os últimos 69 px.
    expect(row!.y + row!.height).toBeLessThanOrEqual(width < 640 ? height - 69 : height);
    expect((await measureWidth(page)).overflow).toBeLessThanOrEqual(0);

    // As ações da linha ficam à vista no computador, sem passar o mouse.
    if (width >= 768) {
      await expect(main.getByRole('button', { name: 'Editar movimentação MERCADO MODELO' })).toBeVisible();
    }
    // A fila de Diversos abre com um toque.
    await main.getByRole('button', { name: 'Abrir Revisar Diversos' }).click();
    await expect(main.getByTestId('diversos-group')).toHaveCount(1);
    await expect(main.getByRole('button', { name: 'Recolher Revisar Diversos' })).toBeFocused();
    expect((await measureWidth(page)).overflow).toBeLessThanOrEqual(0);
    const queue = await main.getByTestId('diversos-review-queue').boundingBox();
    expect(queue!.x + queue!.width).toBeLessThanOrEqual(width - 16);
  });
}
