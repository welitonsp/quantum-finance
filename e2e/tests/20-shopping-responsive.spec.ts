import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

for (const width of [320, 390]) {
  test(`Compras mantém as duas ações visíveis a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await dismissOnboardingIfPresent(page);

    await page.getByRole('button', { name: 'Abrir menu mobile', exact: true }).click();
    await page.getByRole('dialog', { name: 'Navegação principal' })
      .getByRole('button', { name: 'Compras', exact: true }).click();

    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'Compras', exact: true })).toBeVisible();
    for (const name of ['Importar NFC-e', 'Nova lista']) {
      const button = main.getByRole('button', { name, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      // O AppShell recorta o conteúdo horizontal; os dois botões precisam
      // caber por inteiro, não apenas ter uma parte clicável.
      await expect(button).toBeVisible();
      await button.click({ trial: true });
    }
    await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test('Linha do Tempo quebra a linha de filtros em 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);

  await page.getByRole('button', { name: 'Abrir menu mobile', exact: true }).click();
  await page.getByRole('dialog', { name: 'Navegação principal' })
    .getByRole('button', { name: 'Hoje', exact: true }).click();
  const main = page.getByRole('main');
  await main.getByRole('tab', { name: 'Projeções', exact: true }).click();
  await main.getByRole('button', { name: 'Ver 90 dias, com cenários' }).click();
  const filter = main.getByRole('button', { name: 'Média diária', exact: true });
  await filter.scrollIntoViewIfNeeded();
  await expect(filter).toBeInViewport({ ratio: 1 });
  await filter.click();
  await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});
