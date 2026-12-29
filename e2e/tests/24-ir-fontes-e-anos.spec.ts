import { annualFixture, statement } from '../helpers/annualFixture';
import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

// Valores fictícios. Vetores A26-16 e A25-02 de docs/tax/TEST-VECTORS.md.
test('IR · soma duas fontes pagadoras e troca as regras pelo ano escolhido', async ({ page }) => {
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Remuneração', exact: true }).first().click();
  await page.getByRole('tab', { name: 'Imposto de Renda' }).click();

  const sources = page.getByRole('group', { name: 'Fontes oficiais monitoradas' });
  await sources.locator('summary').click();
  await expect(sources.getByRole('link', { name: 'Receita Federal: tabelas de 2026' }))
    .toHaveAttribute('href', 'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026');
  await expect(sources.getByRole('status')).toContainText('Fontes monitoradas: 7.');
  await expect(sources.getByRole('listitem')).toHaveCount(7);
  await expect(sources).toContainText('A leitura não confirma a vigência das regras');
  await sources.locator('summary').click();

  const main = page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)');
  await main.fill('48.000,00');
  await page.getByRole('button', { name: 'Adicionar outra fonte pagadora' }).click();
  await expect(page.getByLabel('Nome da fonte (opcional)')).toBeFocused();
  await page.getByLabel('Rendimentos tributáveis (sem o 13º)', { exact: true }).fill('48.000,00');
  await expect(page.getByText('Imposto a pagar estimado', { exact: true }).locator('..')).toContainText('10.644,34');

  const year = page.getByLabel('Ano dos rendimentos');
  await year.selectOption('2025');
  await expect(main).toHaveValue('');
  await main.fill('60.000,00');
  await expect(page.getByText('Imposto a pagar estimado', { exact: true }).locator('..')).toContainText('2.745,03');

  await year.selectOption('2027');
  await main.fill('60.000,00');
  await expect(page.getByRole('alert').filter({ hasText: 'ainda não publicou a tabela' })).toBeVisible();
  await expect(page.getByText('Imposto devido no ano')).toHaveCount(0);
});

test('IR · confere os informes de duas fontes e soma as duas', async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem('theme', 'system'));
  await page.emulateMedia({ colorScheme: 'light' });
  const files = [];
  for (const [id, taxable, withheld] of [['11.111.111/0001-11', '50.000,00', '100,00'], ['22.222.222/0001-22', '48.000,00', '0,00']] as const) {
    const paper = await context.newPage();
    await paper.setContent(statement(id, taxable, withheld));
    files.push({ name: `${id.slice(0, 2)}.pdf`, mimeType: 'application/pdf', buffer: await paper.pdf() });
    await paper.close();
  }
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Remuneração', exact: true }).first().click();
  await page.getByRole('tab', { name: 'Imposto de Renda' }).click();
  await page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)').fill('48.000,00');
  await page.getByLabel('Conferir com os informes em PDF').setInputFiles(files);

  const first = page.getByRole('region', { name: 'Informe da fonte 11.111.111/0001-11' });
  const second = page.getByRole('region', { name: 'Informe da fonte 22.222.222/0001-22' });
  await expect(second.getByRole('status')).toContainText('Confere com a tela.');
  const summary = page.getByRole('status', { name: 'Conferência dos informes' });
  await expect(summary).toContainText('1 de 2 lidos');
  await expect(summary).toContainText('Fontes da tela com informe associado: 1 de 1.');
  const add = first.getByRole('button', { name: 'Adicionar esta fonte' });
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(first.getByRole('status')).toBeFocused();
  await expect(first.getByRole('status')).toContainText('Confere com a tela.');
  await expect(page.getByText('Soma das 2 fontes')).toContainText('98.000,00');
  await expect(summary).toContainText('2 de 2 lidos');
  await first.getByRole('combobox').selectOption('0');
  await expect(summary).toContainText('0 de 2 lidos');
  await expect(summary).toContainText('Fontes da tela com informe associado: 1 de 2.');
  await expect(summary).toContainText('Sem informe associado: Fonte 2');
  for (const card of [first, second]) {
    await expect(card.getByRole('status')).toContainText('Há mais de um informe ligado a esta fonte');
  }
  await first.getByRole('combobox').selectOption('1');
  await expect(summary).toContainText('2 de 2 lidos');
  await page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)').fill('49.000,00');
  await expect(summary).toContainText('1 de 2 lidos');
  await expect(second.getByRole('status')).toContainText('1 valor diferente');
  await expect(summary).toContainText('Fontes da tela com informe associado: 2 de 2.');
  await expect(summary).not.toContainText('Sem informe associado');
  const difference = second.getByRole('rowheader', { name: /Valor diferente/ });
  await expect(difference).toBeVisible();
  await expect(first.getByText('Valor diferente', { exact: true })).toHaveCount(0);
  await second.getByRole('combobox').focus();
  await page.keyboard.press('Tab');
  await expect(second.getByRole('button', { name: 'Usar os valores do informe' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(second.getByRole('status')).toBeFocused();
  await expect(second.getByRole('status')).toContainText('Confere com a tela.');
  await expect(difference).toHaveCount(0);
  await expect(page.getByText('Soma das 2 fontes')).toContainText('98.000,00');
  const table = first.getByRole('table', { name: 'Comparação dos valores do informe com a tela' });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expect.poll(() => page.locator('html').evaluate(el => el.classList.contains('dark'))).toBe(colorScheme === 'dark');
    for (const width of [320, 390, 768, 1280, 1366, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      if (process.env.QF_SHOTS) { await first.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.QF_SHOTS}/ir-${width}${colorScheme === 'dark' ? '-dark' : ''}.png` }); }
      await expect(table).toBeVisible();
      await expect(first.getByRole('status')).toContainText('Confere com a tela.');
      expect(await first.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  }
  await page.getByLabel('Conferir com os informes em PDF').setInputFiles(files[0]!);
  await expect(page.getByText(/Já há um informe desta fonte/)).toBeVisible();

  const input = page.getByLabel('Conferir com os informes em PDF');
  const sum = page.getByText('Soma das 2 fontes');
  const remove = { name: 'Retirar da conferência' };
  await first.getByRole('button', remove).press('Enter');
  await expect(first).toHaveCount(0);
  await expect(summary).toContainText('Sem informe associado: Fonte 2');
  await expect(second.getByRole('combobox')).toBeFocused();
  await expect(sum).toContainText('98.000,00');

  // Recolocar o primeiro PDF no fim permite testar o retorno à fonte anterior.
  await input.setInputFiles(files[0]!);
  await first.getByRole('button', remove).press('Space');
  await expect(first).toHaveCount(0);
  await expect(second.getByRole('combobox')).toBeFocused();
  await second.getByRole('button', remove).press('Enter');
  await expect(second).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(summary).toHaveCount(0);
  await expect(sum).toContainText('98.000,00');

  // O segundo informe ocupa a posição 21 e só deve entrar na próxima seleção.
  const batch = Array.from({ length: 20 }, (_, i) => ({ ...files[0]!, name: `copia-${i}.pdf` }));
  await input.setInputFiles([...batch, files[1]!]);
  const limit = page.getByRole('alert').filter({ hasText: 'Limite de 20 arquivos por seleção' });
  await expect(limit).toContainText('a partir do 21º ficaram de fora');
  await expect(first).toBeVisible();
  await expect(second).toHaveCount(0);
  await input.setInputFiles(files[1]!);
  await expect(summary).toContainText('2 de 2 lidos');
  await expect(limit).toHaveCount(0);
  await expect(sum).toContainText('98.000,00');
});

test('IR · altas rendas: calcula o imposto mínimo depois da conferência', async ({ page }) => {
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Remuneração', exact: true }).first().click();
  await page.getByRole('tab', { name: 'Imposto de Renda' }).click();
  await page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)').fill('120.000,00');
  await page.getByLabel('Imposto retido na fonte (sem o do 13º)').fill('20.000,00');
  await page.getByText('3. Outras deduções, 13º e pagamentos antecipados').click();
  await page.getByLabel(/^Outros rendimentos isentos/).fill('780.000,00');
  const box = page.getByRole('group', { name: 'Tributação mínima de altas rendas' });
  await expect(page.getByText('Imposto devido no ano')).toHaveCount(0);
  await box.getByLabel('Retenção de 10% sobre dividendos').fill('10.000,00');
  await box.getByLabel(/Conferi o que fica fora/).check();
  await expect(box.getByRole('status')).toContainText('27.755,66');
  await expect(page.getByText('Imposto a pagar estimado', { exact: true }).locator('..')).toContainText('15.000,00');
  for (const width of [320, 390, 768, 1280, 1366, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    if (process.env.QF_SHOTS) { await box.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.QF_SHOTS}/altas-${width}.png` }); }
    expect(await box.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }

  const decimo = page.getByLabel('13º salário', { exact: true });
  const withheld = page.getByLabel('Imposto retido sobre o 13º', { exact: true });
  const definitive = box.getByLabel(/^Imposto já pago só na fonte/);
  await decimo.fill('8.800,33');
  await withheld.fill('789,10');
  await definitive.fill('1.234,56');
  await page.locator('summary').filter({ hasText: 'Detalhes do resultado' }).click();
  await page.getByRole('button', { name: 'Memória de cálculo', exact: true }).click();
  const downloadMemory = async () => {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Baixar ajuste informado (TXT)' }).click(),
    ]);
    expect(file.suggestedFilename()).toBe('irpf-2026-ajuste.txt');
    const parts: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) parts.push(Buffer.from(chunk));
    return Buffer.concat(parts).toString('utf8');
  };
  const reviewed = await downloadMemory();
  expect(reviewed).toMatch(/Separado do ajuste .*8\.800,33.*789,10/);
  expect(reviewed).toMatch(/Retenção sobre dividendos .*10\.000,00/);
  expect(reviewed).toMatch(/Imposto definitivo informado sem o 13º .*1\.234,56/);
  expect(reviewed).toContain('depois do complemento');

  await definitive.clear();
  await withheld.clear();
  await decimo.clear();
  await page.getByLabel(/^Outros rendimentos isentos/).fill('100.000,00');
  // Desmarcar remove o grupo inteiro, inclusive o próprio checkbox.
  await box.getByLabel(/Conferi o que fica fora/).click();
  await expect(box).toHaveCount(0);
  const pending = await downloadMemory();
  expect(pending).toContain('não entraram no saldo');
  expect(pending).toContain('saldo anual omitido');
  expect(pending).toMatch(/Retenção sobre dividendos .*10\.000,00/);
  expect(pending).not.toMatch(/8\.800,33|789,10|1\.234,56/);

  await page.getByLabel('Retenção de 10% sobre dividendos').fill('0');
  const ordinary = await downloadMemory();
  expect(ordinary).not.toMatch(/Conferência de altas rendas|Retenção sobre dividendos|saldo anual omitido/);
  expect(ordinary).toContain('Restituição estimada');
});

test('IR · importa ficha anual diretamente e mostra o resultado no celular', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/ir');
  await dismissOnboardingIfPresent(page);
  const taxable = page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)');
  const withheld = page.getByLabel('Imposto retido na fonte (sem o do 13º)');
  await expect(taxable).toBeInViewport({ ratio: 1 });
  await expect(withheld).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Restituição estimada', { exact: true })).toHaveCount(0);
  await testInfo.attach('IR-inicio-celular', { body: await page.screenshot(), contentType: 'image/png' });
  await page.getByLabel('Importar ficha anual do RHNet em PDF').setInputFiles({
    name: 'ficha-ficticia.pdf', mimeType: 'application/pdf', buffer: annualFixture(false, false, true),
  });
  const review = page.getByRole('region', { name: 'Importação da ficha anual' });
  await expect(review.getByText('Confira a ficha de 2026')).toBeVisible();
  await review.getByText('Composição dos proventos', { exact: true }).click();
  await review.getByLabel(/Tipo de provento: 900001/).selectOption('regular');
  await review.getByLabel(/Tipo de provento: 900002/).selectOption('extra');
  await review.getByText('Revisar os proventos do ano', { exact: true }).click();
  for (const code of ['900001', '900002']) {
    await review.getByLabel(new RegExp('Tributação do provento: ' + code)).selectOption('taxable');
  }
  await review.getByText('Revisar os descontos do ano', { exact: true }).click();
  await review.getByLabel(/Tipo de desconto para o IR: 900003/).selectOption('withheld');
  await review.getByRole('button', { name: 'Aplicar ficha à simulação' }).click();
  await expect(taxable).toHaveValue('96.100,00');
  await expect(withheld).toHaveValue('10.800,00');
  const refund = page.getByText('Restituição estimada', { exact: true });
  await expect(refund).toBeInViewport();
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await testInfo.attach(`IR-resumo-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
  }
});

test('IR · limita os campos e equilibra os cartões em monitores largos', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 2560, height: 1214 });
  await page.goto('/#/ir');
  await dismissOnboardingIfPresent(page);
  const income = page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)');
  const health = page.getByLabel('Despesas médicas e plano de saúde', { exact: true });
  await expect(income).toBeVisible();
  await expect(health).toBeVisible();
  for (const width of [1920, 2560]) {
    await page.setViewportSize({ width, height: 1214 });
    const cards = await page.locator('.ir-primary > details, .ir-summary').evaluateAll(nodes =>
      nodes.map(node => {
        const { top, width } = node.getBoundingClientRect();
        return { top, width };
      }));
    expect(cards).toHaveLength(3);
    expect(Math.max(...cards.map(c => c.top)) - Math.min(...cards.map(c => c.top))).toBeLessThan(2);
    expect(Math.max(...cards.map(c => c.width)) / Math.min(...cards.map(c => c.width))).toBeLessThan(1.5);
    for (const field of [income, health]) {
      expect(await field.evaluate(el => el.clientWidth)).toBeLessThanOrEqual(300);
    }
    await testInfo.attach(`IR-painel-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
  }
});
