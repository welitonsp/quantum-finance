import { expect, test } from '@playwright/test';
import { clearEmulatorData, countAgentTransactions, getAnonUser, getAnonUsers, seedAccounts, seedAiConsent } from '../helpers/emulator';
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

    // H0.1b: com a privacidade ligada, Quantum AI e Anti-tarifa não montam,
    // com ou sem consentimento de IA (o portão de consentimento não lê o modo).
    const main = page.getByRole('main');
    await agents.getByRole('button', { name: 'Ir para Quantum AI' }).click();
    await expect(main.getByRole('heading', { name: 'Quantum AI' })).toBeVisible();
    await expect(main.getByText(/Dados ocultos pelo modo privacidade/)).toBeVisible();
    await page.getByRole('tab', { name: 'Agente Anti-Tarifa' }).click();
    await expect(main.getByRole('heading', { name: 'Anti-tarifa' })).toBeVisible();
    await expect(main.getByText(/Dados ocultos pelo modo privacidade/)).toBeVisible();
    expect(await countAgentTransactions()).toBe(before);
  });
}

test('Central Quantum AI e Briefing IA aguardam histórico completo', async ({ page, request }) => {
  test.setTimeout(70_000);
  await clearEmulatorData();
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await seedAiConsent();
  const owner = await getAnonUser();
  if (!owner) throw new Error('Usuário sintético do emulador não encontrado.');
  const root = `projects/${owner.project}/databases/(default)/documents`;
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  for (const [start, end] of [[0, 300], [300, 501]] as const) {
    const res = await request.post(`http://127.0.0.1:8080/v1/${root}:commit`, {
      headers: { Authorization: 'Bearer owner' },
      data: { writes: Array.from({ length: end - start }, (_, offset) => ({
        update: {
          name: `${root}/users/${owner.uid}/transactions/auditoria-ficticia-${start + offset}`,
          fields: {
            description: { stringValue: 'Despesa sintética para auditoria' },
            type: { stringValue: 'saida' },
            date: { stringValue: date },
            createdAt: { timestampValue: new Date(now.getTime() - (start + offset) * 1000).toISOString() },
            category: { stringValue: 'Outros' },
            schemaVersion: { integerValue: '2' },
            value_cents: { integerValue: '100' },
          },
        },
      })) },
    });
    expect(res.ok()).toBeTruthy();
  }

  const budget = await request.patch(
    `http://127.0.0.1:8080/v1/${root}/users/${owner.uid}/budgets/qf-budget-coverage`,
    { headers: { Authorization: 'Bearer owner' }, data: { fields: {
      category: { stringValue: 'Outros' },
      month: { stringValue: date.slice(0, 7) },
      targetAmount: { integerValue: '50050' },
      createdAt: { timestampValue: now.toISOString() },
    } } },
  );
  expect(budget.ok()).toBeTruthy();

  // O app agora busca sozinho as páginas restantes; este teste pausa essa carga
  // (só vale com o emulador) para conferir os avisos do histórico parcial.
  await page.addInitScript(() => window.sessionStorage.setItem('qf:e2e:no-auto-load-history', '1'));
  await page.route(/\/generateAuditReport(?:\?|$)/, route => route.abort());
  const briefingExpenses: number[] = [];
  await page.route(/\/chatWithQuantumAI(?:\?|$)/, route => {
    const cors = {
      'access-control-allow-origin': 'http://localhost:5173',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type, x-firebase-appcheck',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    briefingExpenses.push(route.request().postDataJSON()?.data?.financialContext?.saidas);
    return route.fulfill({ headers: cors, json: { result: { reply: 'Resumo sintético do Playwright.' } } });
  });
  await page.reload();
  await dismissOnboardingIfPresent(page);
  const nav = page.getByRole('navigation', { name: 'Módulos do sistema' });
  await page.getByRole('tab', { name: 'Saúde', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /Briefing IA pausado.*Carregue os lançamentos/ })).toBeVisible();
  expect(briefingExpenses).toEqual([]);
  const health = page.getByRole('region', { name: 'Saúde Financeira' });
  await expect(health.getByRole('status').filter({ hasText: /Saúde Financeira pausada.*Ainda faltam lançamentos/ })).toBeVisible();
  await expect(health.getByText('Score de Saúde', { exact: true })).toHaveCount(0);
  const goals = page.getByRole('region', { name: 'Insights & Metas' });
  const weeklyCashflow = page.getByRole('region', { name: 'Fluxo de Caixa Semanal' });
  const copilot = health.getByRole('region', { name: 'Quantum Copilot' });
  await expect(copilot.getByRole('status')).toContainText('Histórico incompleto');
  const scoreMonth = `http://127.0.0.1:8080/v1/${root}/users/${owner.uid}/scoreHistory/${date.slice(0, 7)}`;
  const getScore = () => request.get(scoreMonth, { headers: { Authorization: 'Bearer owner' } });
  expect((await getScore()).status()).toBe(404);
  await page.getByRole('tab', { name: 'Metas', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /Briefing de Hoje pausado.*Ainda faltam lançamentos/ })).toBeVisible();
  await expect(page.getByText(/Resultado previsto do mês/)).toHaveCount(0);
  await expect(goals.getByRole('status').filter({ hasText: /Desafio de Economia pausado.*Ainda faltam lançamentos/ })).toBeVisible();
  await expect(goals.getByRole('button', { name: 'Novo desafio', exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Projeções', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /Indicadores e gráficos pausados.*Ainda faltam lançamentos/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Carregar mais lançamentos', exact: true })).toBeEnabled();
  await expect(weeklyCashflow.getByRole('status').filter({ hasText: 'Ainda faltam lançamentos' })).toBeVisible();
  await expect(weeklyCashflow.getByLabel('Fluxo de caixa semanal')).toHaveCount(0);
  await expect(weeklyCashflow.getByText('Resultado estimado em 2 semanas')).toHaveCount(0);
  const budgets = page.getByRole('region', { name: 'Orçamentos do mês' });
  await expect(budgets.getByRole('status')).toContainText('Ainda faltam lançamentos');
  const cashForecast = page.getByRole('region', { name: 'Projeção de Fluxo de Caixa' });
  await expect(cashForecast.getByRole('status')).toContainText('Ainda faltam lançamentos');
  await expect(cashForecast.getByText('Saldo em 30 dias', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Evolução', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Evolução do período', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Indicadores do mês' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Resumo', exact: true }).click();
  const summary = page.getByRole('region', { name: 'Resumo financeiro' });
  await expect(summary.getByRole('heading', { level: 1 })).toHaveText('—');
  await expect(summary.getByLabel('Score de saúde financeira: indisponível')).toBeVisible();
  await expect(summary.getByText('Situação:', { exact: true })).toHaveCount(0);
  const spending = page.getByRole('region', { name: 'Posso gastar hoje?' });
  await expect(spending.getByRole('status')).toContainText('Ainda faltam lançamentos');
  await expect(spending.getByText(/R\$/)).toHaveCount(0);
  const alerts = page.getByRole('region', { name: 'Alertas e ações urgentes' });
  await expect(alerts.getByRole('status')).toContainText('Ainda faltam lançamentos');
  await expect(alerts.getByRole('button', { name: 'Orçamento em atenção: Outros' })).toHaveCount(0);
  await nav.getByRole('button', { name: 'IA', exact: true }).click();
  await page.getByRole('tab', { name: 'Quantum AI', exact: true }).click();
  const main = page.getByRole('main');
  const coverage = main.getByRole('region', { name: 'Cobertura do histórico' });
  await expect(coverage.getByRole('status')).toContainText('Histórico financeiro incompleto', { timeout: 20_000 });
  await expect(main.getByText('Projeção Fim do Mês', { exact: true })).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Gerar Auditoria' })).toHaveCount(0);

  await coverage.getByRole('button', { name: 'Carregar mais movimentações' }).click();
  await expect(coverage).toHaveCount(0, { timeout: 20_000 });
  await expect(main.getByText('Projeção Fim do Mês', { exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Gerar Auditoria' })).toBeDisabled();
  await expect(main.getByText(/o relatório não será gerado com uma parte dos dados/)).toBeVisible();

  await nav.getByRole('button', { name: 'Hoje', exact: true }).click();
  await page.getByRole('tab', { name: 'Saúde', exact: true }).click();
  await expect(main.getByText('Resumo sintético do Playwright.')).toBeVisible();
  expect(briefingExpenses).toContain(501);
  await expect(health.getByText('Score de Saúde', { exact: true })).toBeVisible();
  await expect.poll(async () => (await getScore()).status()).toBe(200);
  await expect(copilot.getByText(/Histórico incompleto/)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Metas', exact: true }).click();
  await expect(goals.getByRole('button', { name: 'Novo desafio', exact: true })).toBeVisible();
  if (now.getDate() < new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()) {
    await expect(main.getByText(/Resultado previsto do mês/)).toBeVisible();
  }
  await page.getByRole('tab', { name: 'Projeções', exact: true }).click();
  await expect(weeklyCashflow.getByLabel('Fluxo de caixa semanal')).toBeVisible();
  await expect(weeklyCashflow.getByText('Resultado estimado em 2 semanas')).toBeVisible();
  await expect(cashForecast.getByText('Saldo em 30 dias', { exact: true })).toBeVisible();
  await expect(budgets.getByText(/1 categoria/)).toBeVisible();
  await page.getByRole('button', { name: 'Evolução', exact: true }).click();
  await expect(main.getByRole('heading', { name: 'Evolução do período', exact: true })).toBeVisible();
  await expect(main.getByRole('list', { name: 'Valores por categoria' })).toContainText(/501,00/);
  await page.getByRole('tab', { name: 'Resumo', exact: true }).click();
  const overBudget = alerts.getByRole('button', { name: 'Orçamento estourado: Outros' });
  await expect(overBudget).toContainText(/501,00/);
  await expect(overBudget).toContainText(/500,50/);
  // A ressalva mora junto do cálculo, num toque.
  await spending.getByText('Como calculamos', { exact: true }).click();
  await expect(spending.getByText(/^Estimativa após os fixos e faturas acima; não é a previsão de fechamento do mês\./)).toBeVisible();
  await expect(spending.getByRole('button', { name: 'Consultar projeções no Gêmeo Financeiro' })).toBeVisible();
  await expect(summary.getByRole('heading', { level: 1 })).toContainText('R$');
  await expect(summary.getByText('Situação:', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Saúde', exact: true }).click();
  await expect(main.getByText('Resumo sintético do Playwright.')).toBeVisible();
  const requestsBeforePrivacy = briefingExpenses.length;

  await page.getByRole('banner').getByRole('button', { name: 'Ativar modo privacidade', exact: true }).click();
  await expect(main.getByText('Resumo sintético do Playwright.')).toHaveCount(0);
  await expect(main.getByRole('button', { name: /Briefing IA/ })).toHaveCount(0);
  expect(briefingExpenses).toHaveLength(requestsBeforePrivacy);
});

test('Central Quantum AI calcula comprometimento só com despesas recorrentes ativas', async ({ page, request }) => {
  await clearEmulatorData();
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await seedAiConsent();
  const owner = await getAnonUser();
  if (!owner) throw new Error('Usuário sintético do emulador não encontrado.');
  const root = `projects/${owner.project}/databases/(default)/documents`;
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const writes = [
    ...[
      { id: 'receita', type: 'entrada', cents: '100000' },
      { id: 'avulsa', type: 'saida', cents: '99000' },
    ].map(({ id, type, cents }) => ({ update: {
      name: `${root}/users/${owner.uid}/transactions/qf-fixed-${id}`,
      fields: {
        description: { stringValue: 'Lançamento fictício de teste' },
        category: { stringValue: 'Outros' },
        createdAt: { timestampValue: now.toISOString() },
        date: { stringValue: date },
        type: { stringValue: type },
        value_cents: { integerValue: cents },
        schemaVersion: { integerValue: '2' },
      },
    } })),
    ...[
      { id: 'mensal', active: true, type: 'saida', frequency: 'mensal', cents: '30000' },
      { id: 'anual', active: true, type: 'saida', frequency: 'anual', cents: '120000' },
      { id: 'pausada', active: false, type: 'saida', frequency: 'mensal', cents: '40000' },
      { id: 'entrada', active: true, type: 'entrada', frequency: 'mensal', cents: '60000' },
    ].map(({ id, active, type, frequency, cents }) => ({ update: {
      name: `${root}/users/${owner.uid}/recurringTasks/qf-fixed-${id}`,
      fields: {
        description: { stringValue: 'Recorrência fictícia de teste' },
        category: { stringValue: 'Outros' },
        type: { stringValue: type },
        dueDay: { integerValue: '1' },
        dueMonth: { integerValue: '1' },
        lastExecutedMonth: { stringValue: date.slice(0, 7) },
        frequency: { stringValue: frequency },
        active: { booleanValue: active },
        value: { integerValue: cents },
        schemaVersion: { integerValue: '2' },
      },
    } })),
  ];
  const response = await request.post(`http://127.0.0.1:8080/v1/${root}:commit`, {
    headers: { Authorization: 'Bearer owner' }, data: { writes },
  });
  expect(response.ok()).toBeTruthy();
  await page.reload();
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'IA', exact: true }).click();
  await page.getByRole('tab', { name: 'Quantum AI', exact: true }).click();

  const fixed = page.getByRole('region', { name: 'Comprometimento com despesas fixas' });
  await expect(fixed.getByText('40,0%', { exact: true })).toBeVisible();
  await expect(fixed.getByText(/R\$\s*400,00/)).toBeVisible();
  await expect(fixed.getByText('Atenção', { exact: true })).toBeVisible();
});
