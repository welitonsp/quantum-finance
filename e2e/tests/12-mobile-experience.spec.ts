import { expect, test } from '@playwright/test';
import { countAgentTransactions, getAnonUsers, seedAiConsent } from '../helpers/emulator';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

for (const { width, height, consent } of [
  { width: 320, height: 480, consent: true },
  { width: 390, height: 844, consent: false },
  { width: 768, height: 600, consent: true },
]) {
  test(`navegação e assistente sem sobreposição em ${width}×${height}`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await dismissOnboardingIfPresent(page);

    if (consent) {
      await seedAiConsent();
    } else {
      for (const { project, uid } of await getAnonUsers()) {
        const response = await request.patch(`http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/users/${uid}/consents/current`, {
          headers: { Authorization: 'Bearer owner' },
          data: { fields: { ai: { booleanValue: false } } },
        });
        expect(response.ok()).toBeTruthy();
      }
    }
    await page.reload();
    await dismissOnboardingIfPresent(page);

    const main = page.getByRole('main');
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(page.getByTestId('ai-chat-fab')).toBeHidden();
    await expect(nav.getByText('Histórico', { exact: true })).toBeVisible();
    const mainBox = await main.boundingBox();
    const navBox = await nav.boundingBox();
    expect(mainBox!.y + mainBox!.height).toBeLessThanOrEqual(navBox!.y + 1);

    await nav.getByRole('button', { name: 'Movimentações', exact: true }).click();
    const tablist = main.getByRole('tablist');
    const tabs = tablist.getByRole('tab');
    await expect(tabs).toHaveCount(4);
    for (const tab of await tabs.all()) {
      const box = await tab.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    }
    await expect.poll(() => tablist.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await tabs.first().focus();
    await page.keyboard.press('End');
    await expect(tablist.getByRole('tab', { name: 'Despesas Fixas' })).toBeFocused();
    await expect(tablist.getByRole('tab', { name: 'Despesas Fixas' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(tablist.getByRole('tab', { name: 'Movimentações' })).toBeFocused();
    await expect(tablist.getByRole('tab', { name: 'Movimentações' })).toHaveAttribute('aria-selected', 'true');

    await main.evaluate(el => { el.scrollTop = 1000; });
    await nav.getByRole('button', { name: 'IA', exact: true }).click();
    await expect.poll(() => main.evaluate(el => el.scrollTop)).toBe(0);
    const launch = main.getByRole('button', { name: 'Abrir assistente Quantum AI' });
    await expect(main.getByText(consent ? /Consentimento ativo/ : /Consentimento desativado/)).toBeVisible();
    const before = await countAgentTransactions();
    await launch.click();
    const dialog = page.getByRole('dialog', { name: consent ? 'Assistente Quantum AI' : 'Consentimento de IA necessário' });
    const close = dialog.getByRole('button', { name: consent ? 'Fechar assistente' : 'Fechar aviso de consentimento' });
    await expect(close).toBeFocused();
    await expect(close).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => {
      const b = await dialog.boundingBox();
      return Boolean(b && b.x >= -1 && b.y >= -1 && b.x + b.width <= width + 1 && b.y + b.height <= height + 1);
    }).toBeTruthy();
    if (consent) {
      await expect(dialog.getByRole('textbox', { name: 'Mensagem para o assistente' })).toBeInViewport({ ratio: 1 });
      await expect(dialog.getByRole('button', { name: 'Enviar mensagem' })).toBeInViewport({ ratio: 1 });
    } else {
      await expect(dialog.getByRole('button', { name: 'Ativar consentimento de IA' })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Mensagem para o assistente' })).toHaveCount(0);
    }
    await testInfo.attach(`assistente-${width}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(launch).toBeFocused();
    expect(await countAgentTransactions()).toBe(before);
  });
}
