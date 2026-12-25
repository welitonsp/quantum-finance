// Combinado e resultado: limites, metas e ações confirmadas ao lado do que aconteceu. Dados fictícios.
import { expect, insert, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('mostra o que foi cumprido e o que mudou depois, nas três larguras', async ({ page, account }) => {
  test.setTimeout(90_000);
  const last = monthDate(5, -1);
  const month = last.slice(0, 7);
  await account.seedTransactions([
    { description: 'CINEMA ESTRELA', category: 'Lazer', value_cents: 9_000, date: last },
    { description: 'SUPERMERCADO SOL', category: 'Alimentação', value_cents: 60_001, date: last },
  ]);
  const [purchase] = await account.rows('transactions').then(rows => rows.filter(r => r.description === 'CINEMA ESTRELA'));
  await account.seed('budgets', [
    { category: 'Lazer', target_cents: 10_000, month }, { category: 'Alimentação', target_cents: 60_000, month },
  ]);
  await account.seed('goals', [{ name: 'Viagem', target_cents: 800_000, current_cents: 310_000, deadline: monthDate(1, 7) }]);
  await insert('ai_decisions', [{
    user_id: account.id, intent: 'explain_month', question: 'Registrar cinema de R$ 80,00', user_decision: 'confirmed', outcome_status: 'applied',
    proposed_action: { kind: 'register_purchase', payload: { description: 'CINEMA ESTRELA', amountCents: 8_000, date: last, category: 'Lazer' } },
    result: { id: purchase!.id },
  }]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/cofre-ia');
  await dismissOnboardingIfPresent(page);
  const section = page.getByTestId('combinado-e-resultado');
  await expect(section.getByText('1 de 2 já encerrados foram cumpridos.')).toBeVisible({ timeout: 20_000 });
  await expect(section.getByRole('listitem').filter({ hasText: 'Limite de Lazer' })).toContainText('Cumprido');
  await expect(section.getByRole('listitem').filter({ hasText: 'Limite de Alimentação' })).toContainText('Não cumprido');
  await expect(section.getByRole('listitem').filter({ hasText: 'Meta Viagem' })).toContainText('Em andamento');
  await expect(section.getByRole('listitem').filter({ hasText: 'Compra registrada' })).toContainText('O valor do lançamento hoje é R$ 90,00.');
  for (const [width, height] of [[390, 844], [1366, 768], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => section.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await section.scrollIntoViewIfNeeded();
    if (process.env.QF_SHOTS) await page.screenshot({ path: `${process.env.QF_SHOTS}/combinado-${width}.png` });
  }
  await section.getByRole('button', { name: 'Ver diário completo' }).click();
  const diary = page.getByRole('dialog', { name: 'Diário de Decisões do Copiloto' });
  await expect(diary.getByText('Alterado depois')).toBeVisible();
  await diary.getByRole('button', { name: 'Cumpridas', exact: true }).click();
  await expect(diary.getByText('Nenhuma nesta categoria')).toBeVisible();
});
