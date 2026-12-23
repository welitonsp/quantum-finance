import { expect, test, TestAccount } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('logout separa a meta mensal da próxima conta no mesmo navegador', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('quantum_monthly_goal', '91');
    localStorage.setItem('quantum_privacy_mode', 'true');
    localStorage.setItem('quantum_ai_feedback_log', JSON.stringify([{ description: 'Descrição fictícia antiga' }]));
  });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);

  const monthlyGoals = () => page.evaluate(() => Object.fromEntries(
    Object.keys(localStorage)
      .filter(key => key.startsWith('quantum_monthly_goal:supabase:'))
      .map(key => [key, localStorage.getItem(key)]),
  ));

  await expect.poll(async () => Object.values(await monthlyGoals())).toEqual(['0']);
  const legacyFeedback = () => page.evaluate(() => localStorage.getItem('quantum_ai_feedback_log'));
  await expect.poll(legacyFeedback).toBeNull();
  const [firstKey] = Object.keys(await monthlyGoals());
  if (!firstKey) throw new Error('A primeira sessão não gravou sua meta.');
  await page.evaluate(key => localStorage.setItem(key, '37'), firstKey);
  await page.reload();
  await dismissOnboardingIfPresent(page);
  await expect.poll(async () => (await monthlyGoals())[firstKey]).toBe('37');
  await expect.poll(legacyFeedback).toBeNull();

  await page.getByRole('navigation', { name: 'Módulos do sistema' })
    .getByRole('button', { name: 'Análises', exact: true }).click();
  await expect(page.getByRole('main').getByText(/Dados ocultos pelo modo privacidade/)).toBeVisible();
  await page.getByRole('button', { name: 'Sair do sistema', exact: true }).click();

  // Outra pessoa entra no mesmo navegador.
  const other = await TestAccount.create();
  await other.signIn(page);
  await dismissOnboardingIfPresent(page);
  await expect.poll(async () => Object.keys(await monthlyGoals()).length).toBe(2);
  const goals = await monthlyGoals();
  expect(goals[firstKey]).toBe('37');
  expect(Object.entries(goals).filter(([key]) => key !== firstKey).map(([, value]) => value)).toEqual(['0']);
  expect(await page.evaluate(() => localStorage.getItem('quantum_monthly_goal'))).toBe('91');
  await expect(page.getByRole('button', { name: 'Desativar modo privacidade', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Módulos do sistema' })
    .getByRole('button', { name: 'Hoje', exact: true })).toHaveAttribute('aria-current', 'page');
  await other.remove();
});
