import { expect, test } from '@playwright/test';
import { countAgentTransactions, seedAiConsent } from '../helpers/emulator';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('modo privacidade desmonta o chat aberto e não deixa uma resposta atrasada voltar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await seedAiConsent();
  await page.reload();
  await dismissOnboardingIfPresent(page);

  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let returned = false;
  let chatRequests = 0;
  const callable = /\/chatWithQuantumAI(?:\?|$)/;
  const sent = 'Resposta fictícia visível no chat.';
  const fresh = 'Nova resposta no modo normal.';
  let thirdPrompt = '';
  const late = 'Resposta fictícia atrasada.';
  await page.route(callable, async route => {
    const headers = {
      'access-control-allow-origin': 'http://localhost:5173',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type, x-firebase-appcheck',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const prompt = String(route.request().postDataJSON()?.data?.prompt);
    if (!prompt.startsWith('[ESCOPO FINANCEIRO]')) {
      return route.fulfill({ headers, json: { result: { reply: '{"intent":"get_balances","confidence":0,"slots":{}}' } } });
    }
    const number = ++chatRequests;
    const second = number === 2;
    if (number === 3) thirdPrompt = prompt;
    if (second) await pending;
    await route.fulfill({ headers, json: { result: { reply: second ? late : number === 3 ? fresh : sent } } });
    if (second) returned = true;
  });

  const before = await countAgentTransactions();
  const fab = page.getByTestId('ai-chat-fab');
  await fab.click();
  const dialog = page.getByRole('dialog', { name: 'Assistente Quantum AI' });
  const input = dialog.getByRole('textbox', { name: 'Mensagem para o assistente' });
  const close = dialog.getByRole('button', { name: 'Fechar assistente' });
  await input.fill('Qual meu saldo?');
  await input.press('Enter');
  await expect(dialog.getByText(sent)).toBeVisible();
  await input.fill('Quanto gastei este mês?');
  await input.press('Enter');
  const banner = page.getByRole('banner');
  const turnOff = banner.getByRole('button', { name: 'Desativar modo privacidade', exact: true });
  const access = page.getByRole('main').getByRole('button', { name: 'Abrir assistente Quantum AI' });
  try {
    await expect.poll(() => chatRequests).toBe(2);
    await close.focus();
    await page.keyboard.press('Alt+p');
    await expect(turnOff).toBeFocused();
    await expect(dialog).toHaveCount(0);
    await expect(fab).toHaveCount(0);
    await expect(page.getByText(sent, { exact: true })).toHaveCount(0);
    const nav = page.getByRole('navigation', { name: 'Módulos do sistema' });
    await nav.getByRole('button', { name: 'IA', exact: true }).click();
    await expect(access).toHaveCount(0);
    await expect(page.getByText('Assistente oculto no modo privacidade.')).toBeVisible();
  } finally {
    release();
  }

  await expect.poll(() => returned).toBeTruthy();
  await turnOff.click();
  await expect(dialog).toHaveCount(0);
  await expect(fab).toBeVisible();
  await access.click();
  await expect(close).toBeFocused();
  // Pergunta de leitura, sem os verbos que o guard local trata como registro.\n  await input.fill('Qual é o saldo atual?');
  await input.press('Enter');
  await expect(dialog.getByText(fresh)).toBeVisible();
  await expect(dialog.getByText(late)).toHaveCount(0);
  expect(thirdPrompt).toContain('Qual é o saldo atual?');\n  expect(thirdPrompt).not.toContain(late);
  expect(await page.evaluate(text => Object.keys(sessionStorage).some(
    key => key.startsWith('qf_conversation_') && sessionStorage.getItem(key)?.includes(text),
  ), late)).toBe(false);
  expect(chatRequests).toBe(3);
  expect(await countAgentTransactions()).toBe(before);
});
