import { expect, mockAi, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

for (const { width, theme } of [{ width: 320, theme: 'dark' }, { width: 1440, theme: 'light' }] as const) {
  test(`Quantum Intelligence: fontes, privacidade e consentimento a ${width}px`, async ({ page, account }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(value => {
      localStorage.setItem('theme', value);
      localStorage.setItem('quantum_privacy_mode', 'false');
    }, theme);
    await page.goto('/');
    await dismissOnboardingIfPresent(page);
    const accountId = await account.seedAccount('Conta fictícia P6');
    await account.setAiConsent(false);
    await account.seedTransactions([{
      description: 'Despesa fictícia P6', category: 'Categoria fictícia P6',
      value_cents: 12345, date: monthDate(), account_id: accountId,
    }]);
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

    const before = await account.countTransactions();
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
    expect(await account.countTransactions()).toBe(before);
  });
}

test('Central Quantum AI e Briefing IA aguardam histórico completo', async ({ page, account }) => {
  test.setTimeout(70_000);
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await account.setAiConsent(true);
  const now = new Date();
  const date = now.toLocaleDateString('sv-SE');
  await account.seedTransactions(Array.from({ length: 501 }, () => ({
    description: 'Despesa sintética para auditoria', value_cents: 100, date,
  })));
  await account.seed('budgets', [{ category: 'Outros', month: date.slice(0, 7), target_cents: 50050 }]);

  // O app agora busca sozinho as páginas restantes; este teste pausa essa carga
  // (só vale no build de teste) para conferir os avisos do histórico parcial.
  await page.addInitScript(() => window.sessionStorage.setItem('qf:e2e:no-auto-load-history', '1'));
  const briefingExpenses: Array<number | undefined> = [];
  await mockAi(page, request => {
    if (request.op !== 'chat') return null;
    briefingExpenses.push(request.financialContext?.saidas);
    return 'Resumo sintético do Playwright.';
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
  const savedScores = async () => (await account.rows('score_history')).map(row => row.month);
  expect(await savedScores()).toEqual([]);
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
  // O saldo vem somado pelo banco: vale mesmo com o histórico pela metade.
  await expect(summary.getByRole('heading', { level: 1 })).toHaveText(/-R\$\s*501,00/);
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
  await expect.poll(savedScores).toEqual([date.slice(0, 7)]);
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

test('Central Quantum AI calcula comprometimento só com despesas recorrentes ativas', async ({ page, account }) => {
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await account.setAiConsent(true);
  const date = monthDate();
  await account.seedTransactions([
    { description: 'Lançamento fictício de teste', type: 'entrada', value_cents: 100000, date },
    { description: 'Lançamento fictício de teste', type: 'saida', value_cents: 99000, date },
  ]);
  await account.seed('recurring_tasks', [
    { active: true, type: 'saida', frequency: 'mensal', value_cents: 30000 },
    { active: true, type: 'saida', frequency: 'anual', value_cents: 120000 },
    { active: false, type: 'saida', frequency: 'mensal', value_cents: 40000 },
    { active: true, type: 'entrada', frequency: 'mensal', value_cents: 60000 },
  ].map(row => ({
    description: 'Recorrência fictícia de teste', category: 'Outros', due_day: 1, due_month: 1,
    last_executed_month: date.slice(0, 7), ...row,
  })));
  await page.reload();
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'IA', exact: true }).click();
  await page.getByRole('tab', { name: 'Quantum AI', exact: true }).click();

  const fixed = page.getByRole('region', { name: 'Comprometimento com despesas fixas' });
  await expect(fixed.getByText('40,0%', { exact: true })).toBeVisible();
  await expect(fixed.getByText(/R\$\s*400,00/)).toBeVisible();
  await expect(fixed.getByText('Atenção', { exact: true })).toBeVisible();
});
