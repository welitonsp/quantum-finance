import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

for (const width of [320, 390, 768, 1024, 1280, 1440, 1536, 1920]) {
  test(`controles do cabeçalho cabem em ${width}px`, async ({ page }, testInfo) => {
    const theme = width === 390 || width === 1440 ? 'dark' : 'light';
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await page.goto('/');
    await dismissOnboardingIfPresent(page);

    const header = page.getByRole('banner');
    await expect(header).toBeVisible();
    const names = [
      width < 1024 ? 'Abrir menu mobile' : 'Recolher Menu',
      'Mês anterior',
      'Próximo mês',
      'Ativar modo privacidade',
      theme === 'dark' ? 'Ativar Modo Claro' : 'Ativar Modo Sistema',
      'Registrar transferência entre contas',
      'Adicionar nova transação',
    ];
    for (const name of names) {
      const button = header.getByRole('button', { name, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
      // O shell usa overflow-hidden; o botão deve estar inteiro dentro do próprio cabeçalho.
      const bounds = await header.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(bounds!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
    }
    await expect.poll(() => header.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await header.getByRole('button', { name: 'Adicionar nova transação', exact: true }).click({ trial: true });
    if (width === 390) {
      const period = header.locator('[aria-live="polite"]');
      const initial = (await period.innerText()).trim();
      await header.getByRole('button', { name: 'Mês anterior' }).click();
      await expect.poll(async () => (await period.innerText()).trim()).not.toBe(initial);
      await header.getByRole('button', { name: 'Próximo mês' }).click();
      await expect.poll(async () => (await period.innerText()).trim()).toBe(initial);
    }
    await testInfo.attach(`navegacao-${width}-${theme}`, {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
  });
}

test('menu mobile entrega o foco, fecha com Escape e acompanha a navegação', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);

  const trigger = page.getByRole('button', { name: 'Abrir menu mobile', exact: true });
  const drawer = page.getByRole('dialog', { name: 'Navegação principal' });
  await expect(page.getByRole('navigation', { name: 'Módulos do sistema' })).toBeHidden();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const close = drawer.getByRole('button', { name: 'Fechar menu', exact: true });
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(drawer.getByRole('button', { name: 'Sair do sistema', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await testInfo.attach('menu-mobile-aberto', {
    body: await page.screenshot({ animations: 'disabled' }),
    contentType: 'image/png',
  });
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.getByRole('button', { name: 'Abrir menu completo' }).click();
  await drawer.getByRole('button', { name: 'Movimentações', exact: true }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('banner').getByRole('heading', { name: 'Movimentações' })).toBeVisible();
  await trigger.click();
  await expect(drawer.getByRole('button', { name: 'Movimentações', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('menu desktop pode ser recolhido e reaberto sem perder destinos', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  const sidebar = page.getByRole('complementary', { name: 'Navegação principal' });
  const collapse = page.getByRole('button', { name: 'Recolher Menu', exact: true });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  const expand = page.getByRole('button', { name: 'Expandir Menu', exact: true });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(sidebar.getByRole('button', { name: 'Hoje', exact: true })).toHaveAttribute('aria-current', 'page');
  await expand.click();
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
});

for (const width of [320, 1280]) {
  test(`Planejamento mantém título e seleção de navegação a ${width}px`, async ({ page }, testInfo) => {
    const mobile = width < 1024;
    const theme = mobile ? 'dark' : 'light';
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(value => localStorage.setItem('theme', value), theme);
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    const nav = page.getByRole(mobile ? 'navigation' : 'complementary', { name: 'Navegação principal' });
    const button = nav.getByRole('button', { name: mobile ? 'Planejar' : 'Planejamento', exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-current', 'page');
    expect(await button.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    const title = page.getByRole('main').getByRole('heading', { name: 'Planejamento', level: 1, exact: true });
    await expect(title).toBeVisible();
    // No celular o nome visível da tela é o do topo; o h1 fica só para leitores de tela.
    const visibleTitle = mobile ? page.getByRole('banner').getByRole('heading', { name: 'Planejamento', exact: true }) : title;
    await expect(visibleTitle).toBeVisible();
    await expect.poll(() => visibleTitle.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await testInfo.attach(`planejamento-${theme}`, {
      body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png',
    });
  });
}
