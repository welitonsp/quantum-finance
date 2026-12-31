import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import type { Page, TestInfo } from '@playwright/test';

/** Configurações em submódulos (25/12/2026): cada opção antiga continua a um toque. */

const SECTIONS: readonly [label: string, marker: RegExp][] = [
  ['Categorias', /Suas categorias/],
  ['Regras automáticas', /Nova Regra/],
  ['Aparência', /Esconder valores/],
  ['Notificações', /Lembrete no celular/],
  ['Segurança', /Verificação em duas etapas/],
  ['Privacidade e IA', /Consentimentos/],
  ['Seus dados', /Meus Dados \(LGPD\)/],
  ['Versão e novidades', /Versão aberta neste aparelho/],
];

async function shot(page: Page, testInfo: TestInfo, name: string) {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}

test('no computador, o menu lateral abre cada submódulo', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);

  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Configurações' });
  await expect(dialog.getByRole('heading', { name: 'Visão geral' })).toBeVisible();
  await shot(page, testInfo, 'configuracoes-visao-geral-1440');

  const nav = dialog.getByRole('navigation', { name: 'Seções das configurações' });
  for (const [label, marker] of SECTIONS) {
    await nav.getByRole('button', { name: new RegExp(`^${label}`) }).click();
    await expect(dialog.getByRole('heading', { name: label, exact: true })).toBeVisible();
    await expect(dialog.getByText(marker).first()).toBeVisible();
    await shot(page, testInfo, `configuracoes-${label}-1440`);
  }
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('no celular, a lista leva ao detalhe e volta', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);

  await page.getByRole('button', { name: 'Abrir menu mobile' }).click();
  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Configurações' });
  const nav = dialog.getByRole('navigation', { name: 'Seções das configurações' });
  await expect(nav).toBeVisible();
  await shot(page, testInfo, 'configuracoes-lista-390');

  await nav.getByRole('button', { name: /^Regras automáticas/ }).click();
  await expect(nav).toBeHidden();
  await expect(dialog.getByRole('heading', { name: 'Regras automáticas', exact: true })).toBeVisible();
  await shot(page, testInfo, 'configuracoes-regras-390');
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

  await dialog.getByRole('button', { name: 'Todas as configurações' }).click();
  await expect(nav).toBeVisible();
});
