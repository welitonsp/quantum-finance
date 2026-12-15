import { expect, test, type Locator } from '@playwright/test';
import { countAgentTransactions, getAnonUsers, seedAccounts } from '../helpers/emulator';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

for (const { width, theme } of [{ width: 320, theme: 'dark' }, { width: 1440, theme: 'light' }] as const) {
  test(`Movimentações, Contas e Cartões a ${width}px`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(value => localStorage.setItem('theme', value), theme);
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    await seedAccounts([{ id: 'p7-account', name: 'Conta fictícia P7' }]);
    const users = await getAnonUsers();
    expect(users.length).toBeGreaterThan(0);
    const headers = { Authorization: 'Bearer owner' };
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const closed = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    const closedDate = [closed.getFullYear(), String(closed.getMonth() + 1).padStart(2, '0'), '01'].join('-');
    for (const { project, uid } of users) {
      const root = `http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/users/${uid}`;
      const card = await request.patch(`${root}/creditCards/p7-card`, {
        headers, data: { fields: {
          name: { stringValue: 'Cartão fictício P7' }, limit: { integerValue: '987654' },
          closingDay: { integerValue: '25' }, dueDay: { integerValue: '5' },
          active: { booleanValue: true },
        } },
      });
      expect(card.ok()).toBeTruthy();
      const tx = await request.patch(`${root}/transactions/p7-expense`, {
        headers, data: { fields: {
          title: { stringValue: 'Despesa fictícia P7' }, description: { stringValue: 'Despesa fictícia P7' },
          accountId: { stringValue: 'p7-account' }, type: { stringValue: 'saida' }, category: { stringValue: 'Outros' },
          value_cents: { integerValue: '43210' }, schemaVersion: { integerValue: '2' },
          date: { stringValue: date }, createdAt: { timestampValue: now.toISOString() },
        } },
      });
      expect(tx.ok()).toBeTruthy();
      const oldCharge = await request.patch(`${root}/transactions/p7-closed-charge`, {
        headers, data: { fields: {
          title: { stringValue: 'Compra em fatura antiga P7' }, description: { stringValue: 'Compra em fatura antiga P7' },
          cardId: { stringValue: 'p7-card' }, type: { stringValue: 'saida' }, category: { stringValue: 'Outros' },
          value_cents: { integerValue: '20003' }, schemaVersion: { integerValue: '2' },
          date: { stringValue: closedDate }, createdAt: { timestampValue: now.toISOString() },
        } },
      });
      expect(oldCharge.ok()).toBeTruthy();
    }
    const before = await countAgentTransactions();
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
    await expect.poll(() => title.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const summary = main.getByRole('region', { name: 'Resumo do período' });
    await expect(summary.getByText('1 lançamento', { exact: true })).toBeVisible();
    await expect(summary.getByText(/432,10/).first()).toBeVisible();
    await expect.poll(() => summary.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const type = main.getByRole('group', { name: 'Tipo de movimentação' });
    await checkTarget(type.getByRole('button', { name: 'Transferências' }));
    const advanced = main.getByRole('button', { name: 'Filtros avançados', exact: true });
    await checkTarget(advanced);
    await advanced.click();
    await expect(advanced).toHaveAttribute('aria-expanded', 'true');
    await expect(main.getByLabel('Filtrar por score de risco')).toBeVisible();
    await advanced.click();
    await expect(advanced).toHaveAttribute('aria-expanded', 'false');
    await expect(main.getByLabel('Filtrar por score de risco')).toBeHidden();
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
    await expect(main.getByRole('heading', { name: 'Suas Contas' })).toBeVisible();
    await expect(main.getByRole('region', { name: 'Resumo das contas' })).toBeVisible();
    const account = main.getByRole('button', { name: 'Nova Conta' });
    await checkTarget(account);
    await account.click();
    await expect(main.getByLabel('Nome da Instituição')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(main.getByLabel('Nome da Instituição')).toHaveCount(0);
    await checkTarget(main.getByRole('button', { name: 'Editar Conta fictícia P7' }));
    await testInfo.attach(`contas-${theme}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });

    await main.getByRole('tab', { name: 'Cartões', exact: true }).click();
    await expect(main.getByText('Cartão fictício P7', { exact: true })).toBeVisible();
    await expect(main.getByText(/9\.876,54/).first()).toBeVisible();
    await expect(main.getByText('Fatura atual', { exact: true })).toBeVisible();
    await expect(main.getByText('Saldo a conferir em faturas fechadas', { exact: true })).toBeVisible();
    await expect(main.getByText(/200,03/)).toBeVisible();
    await expect(main.getByText('Não confirmado', { exact: true })).toHaveCount(2);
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
    expect(await countAgentTransactions()).toBe(before);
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
    expect(await countAgentTransactions()).toBe(before);
  });
}
