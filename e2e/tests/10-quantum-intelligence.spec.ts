import { expect, test } from '@playwright/test';
import { countAgentTransactions, getAnonUsers, seedAccounts } from '../helpers/emulator';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

for (const { width, theme } of [{ width: 320, theme: 'dark' }, { width: 1440, theme: 'light' }] as const) {
  test(`Quantum Intelligence: fontes, privacidade e consentimento a ${width}px`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(value => {
      localStorage.setItem('theme', value);
      localStorage.setItem('quantum_privacy_mode', 'false');
    }, theme);
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    await seedAccounts([{ id: 'qf-p6', name: 'Conta fictícia P6' }]);
    const users = await getAnonUsers();
    expect(users.length).toBeGreaterThan(0);
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    for (const { project, uid } of users) {
      const root = `http://127.0.0.1:8080/v1/projects/${project}/databases/(default)/documents/users/${uid}`;
      const headers = { Authorization: 'Bearer owner' };
      const consent = await request.patch(`${root}/consents/current`, { headers, data: { fields: { ai: { booleanValue: false } } } });
      expect(consent.ok()).toBeTruthy();
      const fixture = await request.patch(`${root}/transactions/qf-p6-expense`, {
        headers,
        data: {
          fields: {
            title: { stringValue: 'Despesa fictícia P6' },
            description: { stringValue: 'Despesa fictícia P6' },
            accountId: { stringValue: 'qf-p6' },
            date: { stringValue: date },
            createdAt: { timestampValue: now.toISOString() },
            type: { stringValue: 'saida' },
            category: { stringValue: 'Categoria fictícia P6' },
            value_cents: { integerValue: '12345' },
            schemaVersion: { integerValue: '2' },
          },
        },
      });
      expect(fixture.ok()).toBeTruthy();
    }
    await page.reload();
    await dismissOnboardingIfPresent(page);
    const nav = width < 1024
      ? page.getByRole('navigation', { name: 'Navegação principal' })
      : page.getByRole('navigation', { name: 'Módulos do sistema' });
    await nav.getByRole('button', { name: 'IA', exact: true }).click();

    const local = page.getByRole('region', { name: 'Análises locais' });
    const agents = page.getByRole('region', { name: 'Ferramentas de IA' });
    await expect(local.getByText(/Categoria fictícia P6/)).toBeVisible();
    await expect(agents.getByText(/Consentimento desativado/)).toBeVisible();
    const sources = local.getByRole('button', { name: /Dados utilizados/ });
    await expect(sources).toHaveAttribute('aria-expanded', 'false');
    await sources.focus();
    await page.keyboard.press('Enter');
    await expect(sources).toHaveAttribute('aria-expanded', 'true');
    await expect(local.getByText('Despesas por categoria entre os lançamentos carregados do mês')).toBeVisible();
    for (const section of [local, agents]) {
      const box = await section.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    }
    await testInfo.attach(`quantum-intelligence-${theme}`, {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });

    const header = page.getByRole('banner');
    await header.getByRole('button', { name: 'Mês anterior' }).click();
    await expect(local.getByText('Nenhum destaque neste período')).toBeVisible();
    await header.getByRole('button', { name: 'Próximo mês' }).click();
    await expect(local.getByText(/Categoria fictícia P6/)).toBeVisible();

    const before = await countAgentTransactions();
    expect(before).toBeGreaterThan(0);
    await page.getByRole('banner').getByRole('button', { name: 'Ativar modo privacidade', exact: true }).click();
    await expect(local.getByText('Análises ocultas no modo privacidade.')).toBeVisible();
    await expect(local.getByText(/Categoria fictícia P6/)).toHaveCount(0);
    await expect(sources).toHaveCount(0);

    await agents.getByRole('button', { name: 'Ir para Quantum AI' }).click();
    await expect(page.getByRole('heading', { name: 'IA desativada por privacidade' })).toBeVisible();
    await page.getByRole('tab', { name: 'Agente Anti-Tarifa' }).click();
    await expect(page.getByRole('heading', { name: 'IA desativada por privacidade' })).toBeVisible();
    expect(await countAgentTransactions()).toBe(before);
  });
}
