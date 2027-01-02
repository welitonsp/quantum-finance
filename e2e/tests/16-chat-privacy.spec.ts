import { expect, mockAi, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('modo privacidade desmonta o chat aberto e não deixa uma resposta atrasada voltar', async ({ page, account }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await account.setAiConsent(true);
  await page.reload();
  await dismissOnboardingIfPresent(page);

  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let returned = false;
  let chatRequests = 0;
  const sent = 'Resposta fictícia visível no chat.';
  const fresh = 'Nova resposta no modo normal.';
  let thirdPrompt = '';
  const late = 'Resposta fictícia atrasada.';
  await mockAi(page, async request => {
    const prompt = String(request.prompt);
    if (!prompt.startsWith('[ESCOPO FINANCEIRO]')) return '{"intent":"get_balances","confidence":0,"slots":{}}';
    const number = ++chatRequests;
    if (number === 3) thirdPrompt = prompt;
    if (number !== 2) return number === 3 ? fresh : sent;
    await pending;
    returned = true;
    return late;
  });

  const before = await account.countTransactions();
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
  const turnOff = banner.getByRole('button', { name: 'Mostrar valores', exact: true });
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
    await nav.getByRole('button', { name: 'Hoje', exact: true }).click();
    await page.getByRole('button', { name: 'Analisar meu mês', exact: true }).click();
    await expect(access).toHaveCount(0);
    await expect(page.getByText('Assistente indisponível com os valores escondidos.')).toBeVisible();
  } finally {
    release();
  }

  await expect.poll(() => returned).toBeTruthy();
  await turnOff.click();
  await expect(dialog).toHaveCount(0);
  await expect(fab).toBeVisible();
  await access.click();
  await expect(close).toBeFocused();
  await input.fill('Quanto recebi este mês?');
  await input.press('Enter');
  await expect(dialog.getByText(fresh)).toBeVisible();
  await expect(dialog.getByText(late)).toHaveCount(0);
  expect(thirdPrompt).toContain('Quanto recebi este mês?');
  expect(thirdPrompt).not.toContain(late);
  expect(await page.evaluate(text => Object.keys(sessionStorage).some(
    key => key.startsWith('qf_conversation_') && sessionStorage.getItem(key)?.includes(text),
  ), late)).toBe(false);
  expect(chatRequests).toBe(3);
  expect(await account.countTransactions()).toBe(before);
});
