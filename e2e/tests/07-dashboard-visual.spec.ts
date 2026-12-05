import { test, expect } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { seedAccounts } from '../helpers/emulator';

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`dashboard ${viewport.width}px ${theme}`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
      await page.goto('/');
      await expect(page.getByText('Saldo em Caixa', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
      await dismissOnboardingIfPresent(page);
      await seedAccounts([{ id: 'visual-demo', name: 'Conta de teste visual' }]);
      await page.reload();
      await dismissOnboardingIfPresent(page);
      const balance = page.getByText('Saldo em Caixa', { exact: true }).first();
      await expect(balance).toBeVisible({ timeout: 20_000 });
      // O botão flutuante no mobile tem o mesmo nome acessível; medir somente o CTA do Dashboard.
      const cta = page.getByRole('button', { name: 'Nova transação', exact: true })
        .filter({ hasText: 'Nova Movimentação' });
      await expect(cta).toBeVisible();
      await expect.poll(() => page.locator('html').evaluate(el => el.classList.contains('dark'))).toBe(theme === 'dark');
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      const bounds = await cta.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
      await testInfo.attach('dashboard', { body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });
    });
  }
}
