import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('Ação de 1 Toque: depois de recarregar, conclui a conta sem lançar de novo', async ({ page, account }) => {
  const day = new Date().getDate();
  await account.seedAccount('Conta fictícia');
  await account.seed('recurring_tasks', [{
    description: 'Assinatura fictícia', value_cents: 4567, category: 'Lazer', type: 'saida',
    frequency: 'mensal', due_day: day, active: true, auto_post: true,
  }]);

  // A resposta da confirmação se perde depois de o servidor gravar.
  await page.route('**/rest/v1/rpc/execute_agent_action', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await route.fetch();
    return route.abort();
  });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  const card = page.getByRole('region', { name: 'Ações de 1 Toque' });
  const goals = page.getByRole('tab', { name: 'Metas', exact: true });
  await goals.click();
  await card.getByRole('button', { name: 'Registrar' }).click();
  await page.getByRole('dialog', { name: 'Registrar recorrente' }).getByRole('button', { name: 'Confirmar' }).click();
  await expect.poll(() => account.countTransactions()).toBe(1);

  await page.reload();
  await goals.click();
  await expect(card.getByText('O lançamento já foi registrado.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Registrar' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Concluir' }).click();
  await expect(card).toHaveCount(0);

  expect(await account.countTransactions()).toBe(1);
  expect(await account.rows('recurring_tasks')).toMatchObject([{ last_executed_month: monthDate().slice(0, 7) }]);
  expect(await account.rows('recurring_execution_links')).toHaveLength(1);
});
