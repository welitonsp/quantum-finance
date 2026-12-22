import { test, expect } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { seedAccounts } from '../helpers/emulator';

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
  { width: 320, height: 740 },
]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`dashboard ${viewport.width}px ${theme}`, async ({ page }, testInfo) => {
      // A primeira execução inclui dois carregamentos e a inicialização do emulador.
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Saldo em Caixa', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
      await dismissOnboardingIfPresent(page);
      await seedAccounts([{ id: 'visual-demo', name: 'Conta de teste visual' }]);
      await page.reload({ waitUntil: 'domcontentloaded' });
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
      const main = page.getByRole('main');
      const summary = page.getByRole('region', { name: 'Resumo financeiro' });
      await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      if (viewport.width >= 1920) {
        // Desconta só margens e preenchimento interno. O teto antigo deixava espaço vazio no desktop.
        const mainBounds = await main.boundingBox();
        const summaryBounds = await summary.boundingBox();
        expect(summaryBounds!.width).toBeGreaterThan(mainBounds!.width - 105);
      }
      const cashBox = await summary.getByTestId('hoje-caixa').boundingBox();
      const monthlyBox = await summary.getByTestId('hoje-resumo-mensal').boundingBox();
      expect(cashBox).not.toBeNull();
      expect(monthlyBox).not.toBeNull();
      // O conteúdo responde ao espaço real e preserva a ordem de leitura no celular.
      if (viewport.width >= 1280) {
        expect(monthlyBox!.x).toBeGreaterThan(cashBox!.x + cashBox!.width);
        expect(Math.abs(monthlyBox!.y - cashBox!.y)).toBeLessThanOrEqual(2);
      } else {
        expect(monthlyBox!.y).toBeGreaterThan(cashBox!.y + cashBox!.height);
      }
      await cta.focus();
      await expect(cta).toBeFocused();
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
