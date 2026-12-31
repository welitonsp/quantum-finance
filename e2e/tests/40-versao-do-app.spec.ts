import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';

const SHOTS = process.env.QF_SHOTS;

const SIZES = [
  { name: 'celular', width: 390, height: 844 },
  { name: 'notebook', width: 1366, height: 768 },
  { name: 'computador', width: 1920, height: 1080 },
];

for (const size of SIZES) {
  test(`o menu mostra a versão e abre as novidades (${size.name})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await dismissOnboardingIfPresent(page);

    const published = await (await page.request.get('/version.json')).json() as { version: string };
    if (size.width < 1024) await page.getByRole('button', { name: 'Abrir menu mobile' }).click();
    const button = page.getByRole('button', { name: `Versão ${published.version}, ver novidades` });
    await expect(button).toBeInViewport();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/menu-${size.name}.png` });
    await button.click();

    const dialog = page.getByRole('dialog', { name: 'Configurações' });
    await expect(dialog.getByTestId('app-version')).toHaveText(published.version);
    await expect(dialog.getByText('É a mais recente')).toBeVisible();
    await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/novidades-${size.name}.png` });
  });
}

for (const size of SIZES) {
  test(`depois de atualizar, o app avisa o que mudou (${size.name})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    const news = page.getByTestId('version-news');
    await expect(page.getByRole('main')).toBeVisible();
    await expect(news).toBeHidden();

    await page.evaluate(() => localStorage.setItem('qf:versao:vista', '"1.14.0"'));
    await page.reload();
    await expect(news).toBeInViewport();
    expect((await measureWidth(page)).overflow).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/aviso-${size.name}.png` });

    await news.getByRole('button', { name: 'Ver novidades' }).click();
    await expect(page.getByRole('dialog', { name: 'Configurações' }).getByTestId('app-version')).toBeVisible();
    await expect(news).toBeHidden();
    await page.reload();
    await expect(page.getByRole('main')).toBeVisible();
    await expect(news).toBeHidden();
  });
}
