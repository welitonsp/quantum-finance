import type { Locator } from '@playwright/test';
import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

for (const { width, theme } of [{ width: 320, theme: 'dark' }, { width: 1440, theme: 'light' }] as const) {
  test(`Movimentações, Contas e Cartões a ${width}px`, async ({ page, account }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(value => localStorage.setItem('theme', value), theme);
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    const accountId = await account.seedAccount('Conta fictícia P7');
    const [card] = await account.seed('credit_cards', [
      { name: 'Cartão fictício P7', limit_cents: 987654, closing_day: 25, due_day: 5 },
    ]);
    await account.seedTransactions([
      { description: 'Despesa fictícia P7', value_cents: 43210, date: monthDate(), account_id: accountId },
      { description: 'Compra em fatura antiga P7', value_cents: 20003, date: monthDate(1, -2), card_id: card!.id as string },
    ]);
    const before = await account.countTransactions();
    expect(before).toBeGreaterThan(0);
    await page.reload();
    await dismissOnboardingIfPresent(page);
    const main = page.getByRole('main');
    const nav = width < 1024
      ? page.getByRole('navigation', { name: 'Navegação principal' })
      : page.getByRole('navigation', { name: 'Módulos do sistema' });
    await nav.getByRole('button', { name: 'Movimentações', exact: true }).click();

    async function checkTarget(locator: Locator) {
      await expect(locator).toBeVisible();
      const bounds = await locator.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1);
    }

    const title = main.getByRole('heading', { name: 'Movimentações', level: 1, exact: true });
    await expect(title).toBeVisible();
    // No celular o nome visível da tela é o do topo; o h1 fica só para leitores de tela.
    const visibleTitle = width < 640 ? page.getByRole('banner').getByRole('heading', { name: 'Movimentações', exact: true }) : title;
    await expect(visibleTitle).toBeVisible();
    await expect.poll(() => visibleTitle.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const summary = main.getByRole('region', { name: 'Resumo do período' });
    await expect(summary.getByText('1 lançamento', { exact: true })).toBeVisible();
    await expect(summary.getByText(/432,10/).first()).toBeVisible();
    await expect.poll(() => summary.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const type = main.getByRole('group', { name: 'Tipo de movimentação' });
    await checkTarget(type.getByRole('button', { name: 'Transferências' }));
    await type.getByRole('button', { name: 'Saídas' }).click();
    await expect(type.getByRole('button', { name: 'Saídas' })).toHaveAttribute('aria-pressed', 'true');
    await main.getByRole('button', { name: 'Relatório mensal' }).click();
    const report = main.getByText('Período do Relatório');
    await expect(report).toBeVisible();
    const reportBounds = await report.boundingBox();
    expect(reportBounds!.x).toBeGreaterThanOrEqual(0);
    expect(reportBounds!.x + reportBounds!.width).toBeLessThanOrEqual(width + 1);
    await main.getByRole('button', { name: 'Relatório mensal' }).click();
    await testInfo.attach(`movimentacoes-${theme}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });

    await main.getByRole('tab', { name: 'Contas', exact: true }).click();
    await expect(nav.getByRole('button', { name: 'Movimentações', exact: true })).toHaveAttribute('aria-current', 'location');
    await expect(main.getByRole('heading', { name: 'Contas', exact: true })).toBeVisible();
    await expect(main.getByRole('region', { name: 'Resumo das contas' })).toBeVisible();
    const newAccount = main.getByRole('button', { name: 'Nova Conta' });
    await checkTarget(newAccount);
    await newAccount.click();
    await expect(main.getByLabel('Nome da Instituição')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(main.getByLabel('Nome da Instituição')).toHaveCount(0);
    await main.getByLabel('Opções de Conta fictícia P7').click();
    await checkTarget(main.getByRole('button', { name: 'Editar Conta fictícia P7' }));
    await testInfo.attach(`contas-${theme}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });

    await main.getByRole('tab', { name: 'Cartões', exact: true }).click();
    await expect(main.getByText('Cartão fictício P7', { exact: true })).toBeVisible();
    await expect(main.getByText(/9\.876,54/).first()).toBeVisible();
    await expect(main.getByText('Fatura atual', { exact: true })).toBeVisible();
    await expect(main.getByText('Saldo a conferir em faturas fechadas', { exact: true })).toBeVisible();
    await expect(main.getByText(/200,03/)).toBeVisible();
    await expect(main.getByText('Não confirmado', { exact: true })).toHaveCount(1);
    await expect(main.getByText('Margem Segura', { exact: true })).toHaveCount(0);
    const newCard = main.getByRole('button', { name: 'Novo Cartão' });
    await checkTarget(newCard);
    await newCard.click();
    const color = main.getByRole('button', { name: 'Azul', exact: true });
    await color.click();
    await expect(color).toHaveAttribute('aria-pressed', 'true');
    await main.getByRole('button', { name: 'Cancelar', exact: true }).click();
    const removeCard = main.getByRole('button', { name: 'Excluir cartão Cartão fictício P7' });
    await checkTarget(removeCard);
    await removeCard.click();
    const confirm = main.getByRole('group', { name: 'Excluir cartão Cartão fictício P7?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancelar' }).click();
    await expect(main.getByText('Cartão fictício P7', { exact: true })).toBeVisible();
    await expect.poll(() => main.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await account.countTransactions()).toBe(before);
    await testInfo.attach(`cartoes-${theme}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });

    await page.getByRole('button', { name: 'Ativar modo privacidade', exact: true }).click();
    const privateNotice = main.getByText(/Dados ocultos pelo modo privacidade/);
    await expect(privateNotice).toBeVisible();
    await expect(main.getByText(/9\.876,54|Cartão fictício P7/)).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Novo Cartão' })).toHaveCount(0);

    await main.getByRole('tab', { name: 'Contas', exact: true }).click();
    await expect(privateNotice).toBeVisible();
    await expect(main.getByText('Conta fictícia P7', { exact: true })).toHaveCount(0);
    await expect(main.getByRole('region', { name: 'Resumo das contas', includeHidden: true })).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Editar Conta fictícia P7', includeHidden: true })).toHaveCount(0);

    await main.getByRole('tab', { name: 'Movimentações', exact: true }).click();
    await expect(privateNotice).toBeVisible();
    await expect(main.getByText(/432,10|Despesa fictícia P7/)).toHaveCount(0);
    await expect(main.getByRole('region', { name: 'Resumo do período', includeHidden: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Desativar modo privacidade', exact: true }).click();
    await expect(main.getByRole('region', { name: 'Resumo do período' }).getByText(/432,10/).first()).toBeVisible();
    expect(await account.countTransactions()).toBe(before);
  });
}
