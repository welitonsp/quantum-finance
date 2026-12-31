import type { Locator, Page } from '@playwright/test';
import { fakeHousing } from '../../src/features/debts/housingStatement.fixture';
import { fakeContract } from '../../src/features/debts/loanContract.fixture';
import { annualFixture } from '../helpers/annualFixture';
import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { textPdf } from '../helpers/textPdf';

async function checkPayrollLayout(page: Page, scope: Locator) {
  const summary = scope.locator('.payroll-summary');
  await expect(summary).toBeVisible();
  for (const width of [320, 390, 1366, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    const cards = await summary.locator('dl > div').evaluateAll(nodes => nodes.map(node => {
      const { top, width } = node.getBoundingClientRect();
      return { top, width, overflow: node.scrollWidth - node.clientWidth };
    }));
    expect(cards).toHaveLength(3);
    expect(cards.every(card => card.overflow <= 1)).toBe(true);
    expect(await summary.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    if (width >= 1366) {
      expect(new Set(cards.map(card => card.top)).size).toBe(1);
      expect(Math.max(...cards.map(card => card.width)) / Math.min(...cards.map(card => card.width))).toBeLessThan(1.3);
    } else {
      expect(cards[0]!.top).toBeLessThan(cards[1]!.top);
    }
    if (width === 390 || width === 1920) {
      await test.info().attach(`Resumo-${width}`, { body: await summary.screenshot(), contentType: 'image/png' });
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

function fixture({ short = false, differentNet = false, prior = false, annualCase = '' } = {}) {
  const contents = (cells: [number, number, string][]) => cells.map(
    ([x, y, text]) => `BT /F1 10 Tf 1 0 0 1 ${x} ${y} Tm (${text}) Tj ET`,
  ).join('\n') + '\n';
  const label: [number, number, string][] = [[48, 700, 'PROVENTOS/DESCONTOS'], [325, 700, 'QTDE'], [548, 700, 'VALOR']];
  const pages = [
    contents([
      [48, 810, 'CONTRACHEQUE FICTICIO - SOMENTE TESTE'],
      [48, 770, 'Referencia'], [48, 758, annualCase ? '02/2031' : prior ? '08/2030' : '09/2030'],
      [48, 740, 'Nome Servidor'], [48, 728, 'Cadastro Ficticio Nao Exibir'],
      ...label,
      [48, 674, annualCase ? '900001 Base de exemplo' : '100001 Salario de teste'], [325, 674, '1'], [548, 674, annualCase ? '5.000,00' : prior ? '5.040,10' : '5.240,10'],
      [48, 654, annualCase === 'different' ? '900006 Extra alternativo' : annualCase ? '900002 Extra de exemplo' : '100002 Adicional de teste'], [548, 654, annualCase ? '100,00' : '120,03'],
      [48, 644, 'de atividade ficticia'],
    ]),
    contents([
      ...label,
      ...(!short ? [[48, 674, annualCase ? '900003 Desconto de exemplo' : '200001 Desconto de teste'], [325, 674, '2 de 6'], [548, 674, annualCase ? '1.000,00' : '500,08']] as [number, number, string][] : []),
      [48, 620, 'Rendimentos'], [225, 620, 'Descontos'], [390, 620, 'Liquido'],
      [48, 608, annualCase ? '5.100,00' : prior ? '5.160,13' : '5.360,13'], [225, 608, annualCase ? '1.000,00' : '500,08'], [390, 608, annualCase ? '4.100,00' : differentNet ? '4.860,04' : prior ? '4.660,05' : '4.860,05'],
    ]),
  ];
  const stream = (text: string) => `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}endstream`;
  const page = (content: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents ${content} 0 R >>`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>', page(5),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream(pages[0]!), page(7), stream(pages[1]!),
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf);
}

test('confere duas páginas no RHNet sem persistir e recusa leitura parcial', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  const section = page.getByRole('region', { name: 'Contracheque mensal', exact: true });
  const fileInput = section.getByLabel('Selecionar contracheque mensal em PDF');
  const writes: string[] = [];
  page.on('request', request => {
    const data = request.postData() ?? '';
    if (/application\/pdf|%PDF-|4\.860,05|Cadastro Ficticio Nao Exibir/.test(`${request.headers()['content-type'] ?? ''} ${data}`)) writes.push(request.method());
  });
  const select = (buffer: Buffer) => fileInput.setInputFiles({ name: 'teste-rhnet.pdf', mimeType: 'application/pdf', buffer });

  await select(fixture());
  await expect(section.getByRole('status')).toHaveText('Totais conferidos até o centavo.');
  await expect(section.getByText('09/2030')).toBeVisible();
  await checkPayrollLayout(page, section);
  await expect(section.getByText(/^R\$\s*4\.860,05$/)).toBeVisible();
  await expect(section.getByText(/Adicional de teste de atividade ficticia/)).toBeVisible();
  await expect(section.getByRole('cell', { name: /Desconto de teste.*2 de 6/ })).toBeVisible();
  await expect(section.getByText(/Cadastro Ficticio/)).toHaveCount(0);
  expect(writes).toEqual([]);

  for (const pdf of [fixture({ short: true }), fixture({ differentNet: true })]) {
    await select(pdf);
    await expect(section.getByRole('alert')).toContainText('Não foi possível conferir todas as rubricas');
    await expect(section.getByRole('group', { name: 'Rubricas conferidas' })).toHaveCount(0);
  }

  await select(fixture());
  await expect(section.getByRole('status')).toHaveText('Totais conferidos até o centavo.');
  await page.getByRole('banner').getByRole('button', { name: 'Esconder valores' }).click();
  await expect(section.getByRole('group', { name: 'Rubricas conferidas' })).not.toContainText(/R\$\s*-?\d|\d,\d{2}(?!\d|%)/);
  await page.getByRole('banner').getByRole('button', { name: 'Mostrar valores' }).click();
  await expect(section.getByRole('group', { name: 'Rubricas conferidas' })).toContainText(/R\$\s*\d/);
  expect(writes).toEqual([]);
});

test('explica o líquido entre meses apenas com confirmação e apaga comparação ao trocar o PDF', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  const section = page.getByRole('region', { name: 'Contracheque mensal', exact: true });
  const input = section.getByLabel('Selecionar contracheque mensal em PDF');
  const pdf = (prior = false) => ({ name: 'fixture.pdf', mimeType: 'application/pdf', buffer: fixture({ prior }) });
  await input.setInputFiles(pdf());
  const other = section.getByLabel('Selecionar outro mês em PDF');
  await other.setInputFiles(pdf());
  await expect(section.getByRole('alert')).toHaveText(/mesma competência/);

  await other.setInputFiles(pdf(true));
  const confirm = section.getByRole('checkbox', { name: /mesma fonte pagadora/ });
  const impacts = section.getByRole('list', { name: 'Impacto das rubricas no líquido' });
  await expect(confirm).toBeVisible();
  await expect(impacts).toHaveCount(0);
  await confirm.check();
  await expect(section.getByText(/variação de \+R\$\s*200,00 no líquido/)).toBeVisible();
  await expect(impacts.getByText('Salario de teste (provento)')).toBeVisible();

  await input.setInputFiles(pdf(true));
  await expect(confirm).toHaveCount(0);
  await expect(impacts).toHaveCount(0);
  await other.setInputFiles(pdf());
  await expect(confirm).not.toBeChecked();
  await confirm.check();
  await expect(impacts).toBeVisible();
  await page.getByRole('banner').getByRole('button', { name: 'Esconder valores' }).click();
  await expect(impacts).not.toContainText(/R\$\s*-?\d|\d,\d{2}(?!\d|%)/);
});

test('categoriza desconto em folha na prévia e descarta a escolha ao trocar ou limpar o PDF', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  const section = page.getByRole('region', { name: 'Contracheque mensal', exact: true });
  const input = section.getByLabel('Selecionar contracheque mensal em PDF');
  const pdf = (prior = false) => ({ name: 'fixture.pdf', mimeType: 'application/pdf', buffer: fixture({ prior }) });
  const group = section.getByRole('group', { name: 'Revisar descontos em folha' });
  const category = group.getByRole('combobox', { name: /Desconto de teste/ });
  const writes: string[] = [];
  page.on('request', request => {
    if (/200001|500,08|%PDF-/.test(request.postData() ?? '')) writes.push(request.method());
  });
  await input.setInputFiles(pdf());
  await expect(category).toHaveValue('');
  await category.selectOption('health');
  await expect(group.getByText('Todas as rubricas foram categorizadas nesta prévia.')).toBeVisible();
  await expect(group.locator('dd')).toHaveText(/500,08/);
  await expect(section.getByText(/^R\$\s*4\.860,05$/)).toBeVisible();
  await group.getByRole('button', { name: 'Limpar categorias' }).click();
  await expect(category).toHaveValue('');
  await category.selectOption('payrollLoan');
  await input.setInputFiles(pdf(true));
  await expect(section.getByText('08/2030')).toBeVisible();
  await expect(category).toHaveValue('');
  await category.selectOption('other');
  await page.getByRole('banner').getByRole('button', { name: 'Esconder valores' }).click();
  await expect(group).not.toContainText(/R\$\s*-?\d|\d,\d{2}(?!\d|%)/);
  await page.getByRole('banner').getByRole('button', { name: 'Mostrar valores' }).click();
  await input.setInputFiles(pdf());
  await expect(category).toHaveValue('');
  expect(writes).toEqual([]);
});

test('abre a ficha anual local, mantém meses em branco e recusa total divergente', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  await page.getByRole('tab', { name: 'Ficha anual', exact: true }).click();
  const section = page.getByRole('region', { name: 'Ficha financeira anual', exact: true });
  const input = section.getByLabel('Selecionar ficha financeira anual em PDF');
  const writes: string[] = [];
  page.on('request', request => {
    if (/900002|Cadastro Ficticio Nao Exibir|%PDF-/.test(request.postData() ?? '')) writes.push(request.method());
  });
  const select = (buffer: Buffer) => input.setInputFiles({ name: 'ficha-ficticia.pdf', mimeType: 'application/pdf', buffer });
  await select(annualFixture());
  const panel = section.getByRole('region', { name: 'Visão anual · 2031' });
  const table = panel.getByRole('table', { name: 'Ficha 2031 por rubrica e mês, valores em R$' });
  await expect(panel.getByRole('definition').filter({ hasText: /48\.100,00/ })).toBeVisible();
  await checkPayrollLayout(page, panel);
  const extraCells = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /900002/ }) }).getByRole('cell');
  await expect(extraCells.nth(0)).toContainText('Sem valor na ficha');
  await expect(extraCells.nth(1)).toHaveText('100,00');
  await expect(extraCells.nth(3)).toHaveText('0,00');
  await page.setViewportSize({ width: 390, height: 844 });
  const graph = panel.getByRole('region', { name: 'Evolução do líquido' });
  await graph.getByRole('button', { name: /Destacar Dez/ }).click();
  await expect(graph.getByText('Dez/2031', { exact: true })).toBeVisible();
  await expect(table.getByRole('button', { name: 'Dez', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const viewport = panel.getByRole('region', { name: 'Tabela anual de rubricas' });
  await expect.poll(() => viewport.evaluate(el => {
    const cells = el.querySelectorAll('thead th');
    const column = cells[12]!.getBoundingClientRect();
    return column.left >= cells[0]!.getBoundingClientRect().right - 1 && column.right <= el.getBoundingClientRect().right + 1;
  })).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await table.getByRole('button', { name: 'Fev', exact: true }).click();
  await expect(table.getByRole('button', { name: 'Fev', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByText('Fev/2031', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Descontos', exact: true }).click();
  await expect(table.getByRole('rowheader', { name: /900002/ })).toHaveCount(0);
  await expect(table.getByRole('rowheader', { name: /900003/ })).toBeVisible();
  await expect(section.getByText('Cadastro Ficticio Nao Exibir')).toHaveCount(0);
  await select(annualFixture(true));
  await expect(section.getByRole('alert')).toContainText('Não foi possível conferir a ficha anual');
  await expect(panel).toHaveCount(0);
  await select(annualFixture());
  await expect(panel).toBeVisible();
  await page.getByRole('banner').getByRole('button', { name: 'Esconder valores' }).click();
  await expect(panel).not.toContainText(/R\$\s*-?\d|\d,\d{2}(?!\d|%)/);
  expect(writes).toEqual([]);
});

test('explica a variação entre competências da ficha anual e limpa a análise ao trocar o PDF', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  await page.getByRole('tab', { name: 'Ficha anual', exact: true }).click();
  const section = page.getByRole('region', { name: 'Ficha financeira anual', exact: true });
  const input = section.getByLabel('Selecionar ficha financeira anual em PDF');
  const select = (buffer: Buffer) => input.setInputFiles({ name: 'ficha-ficticia.pdf', mimeType: 'application/pdf', buffer });
  await select(annualFixture());
  const analysis = section.getByRole('group', { name: 'Por que o líquido da ficha mudou?' });
  const first = analysis.getByLabel('Primeiro mês da comparação');
  const second = analysis.getByLabel('Segundo mês da comparação');
  const impacts = analysis.getByRole('list', { name: 'Impacto das rubricas da ficha no líquido' });
  await first.selectOption('1');
  await second.selectOption('1');
  await expect(analysis.getByRole('alert')).toHaveText('Selecione dois meses diferentes.');
  await expect(impacts).toHaveCount(0);
  await second.selectOption('0');
  await expect(analysis.getByRole('status')).toHaveText(/01\/2031 → 02\/2031: variação de \+R\$\s*100,00 no líquido/);
  await expect(impacts.getByText('Extra de exemplo em folha (provento)')).toBeVisible();
  await expect(impacts.getByText(/^\+R\$\s*100,00$/)).toBeVisible();
  await second.selectOption('2');
  await expect(analysis.getByRole('status')).toHaveText(/02\/2031 → 03\/2031: variação de -R\$\s*100,00 no líquido/);
  await expect(impacts.getByText(/^-R\$\s*100,00$/)).toBeVisible();
  await select(annualFixture());
  await expect(first).toHaveValue('');
  await expect(second).toHaveValue('');
  await expect(impacts).toHaveCount(0);
  await first.selectOption('0');
  await second.selectOption('1');
  await expect(impacts).toBeVisible();
  await page.getByRole('banner').getByRole('button', { name: 'Esconder valores' }).click();
  await expect(analysis).not.toContainText(/R\$\s*-?\d|\d,\d{2}(?!\d|%)/);
});

test('filtra relatório anual e baixa apenas as rubricas exibidas em CSV e PDF', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  await page.getByRole('tab', { name: 'Ficha anual', exact: true }).click();
  const section = page.getByRole('region', { name: 'Ficha financeira anual', exact: true });
  const input = section.getByLabel('Selecionar ficha financeira anual em PDF');
  const select = (buffer: Buffer) => input.setInputFiles({ name: 'ficha-ficticia.pdf', mimeType: 'application/pdf', buffer });
  await select(annualFixture());
  const report = section.getByRole('region', { name: 'Relatório de rubricas' });
  const period = report.getByLabel('Competência do relatório');
  const search = report.getByRole('searchbox', { name: 'Buscar rubrica' });
  const button = report.getByRole('button', { name: 'Baixar CSV do recorte' });
  await search.fill('900002');
  await period.selectOption('0');
  await expect(report.getByRole('status')).toContainText('Nenhuma rubrica');
  await expect(button).toBeDisabled();
  await period.selectOption('3');
  await expect(report.getByRole('table').getByText('R$ 0,00')).toBeVisible();
  await period.selectOption('1');
  await expect(report.getByRole('table').getByText('R$ 100,00')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toBe('quantum-rubricas-2031-02.csv');
  const stream = await download.createReadStream();
  const parts: Buffer[] = [];
  for await (const part of stream) parts.push(Buffer.from(part));
  const csv = Buffer.concat(parts).toString('utf8');
  expect(csv).toContain('2031-02;900002;Provento;100,00');
  expect(csv).not.toMatch(/900001|900003|Extra de exemplo|Cadastro Ficticio/);
  const [pdfDownload] = await Promise.all([
    page.waitForEvent('download'), report.getByRole('button', { name: 'Baixar PDF do recorte' }).click(),
  ]);
  expect(pdfDownload.suggestedFilename()).toBe('quantum-rubricas-2031-02.pdf');
  const pdfStream = await pdfDownload.createReadStream();
  const pdfParts: Buffer[] = [];
  for await (const part of pdfStream) pdfParts.push(Buffer.from(part));
  const pdf = Buffer.concat(pdfParts).toString('ascii');
  expect(pdf).toMatch(/^%PDF-1\.4/);
  expect(pdf).toContain('(900002)');
  expect(pdf).toContain('(R$ 100,00)');
  expect(pdf).not.toMatch(/900001|900003|Extra de exemplo|Cadastro Ficticio/);
  await select(annualFixture());
  await expect(search).toHaveValue('');
  await expect(period).toHaveValue('all');
  await page.getByRole('banner').getByRole('button', { name: 'Esconder valores' }).click();
  await expect(report).not.toContainText(/R\$\s*-?\d|\d,\d{2}(?!\d|%)/);
});

test('classifica proventos automaticamente e permite revisão na ficha anual', async ({ page }) => {
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  await page.getByRole('tab', { name: 'Ficha anual', exact: true }).click();
  const section = page.getByRole('region', { name: 'Ficha financeira anual', exact: true });
  const input = section.getByLabel('Selecionar ficha financeira anual em PDF');
  const select = () => input.setInputFiles({ name: 'ficha-ficticia.pdf', mimeType: 'application/pdf', buffer: annualFixture() });
  await select();
  const composition = section.getByRole('region', { name: 'Composição dos proventos' });
  await composition.getByText('Composição dos proventos', { exact: true }).click();
  const period = composition.getByLabel('Competência da composição');
  const base = composition.getByLabel(/Tipo de provento: 900001/);
  const extra = composition.getByLabel(/Tipo de provento: 900002/);
  const totals = composition.getByRole('definition');
  await period.selectOption('1');
  await expect(extra).toHaveValue('extra');
  await expect(totals.last()).toHaveText('R$ 5.000,00');
  await base.selectOption('regular');
  await extra.selectOption('extra');
  await expect(totals.nth(0)).toHaveText('R$ 5.000,00');
  await expect(totals.nth(2)).toHaveText('R$ 100,00');
  await period.selectOption('0');
  await expect(extra).toHaveCount(0);
  await expect(totals.nth(2)).toHaveText('R$ 0,00');
  await select();
  await composition.getByText('Composição dos proventos', { exact: true }).click();
  await expect(period).toHaveValue('all');
  await expect(base).toHaveValue('pending');
  await page.getByRole('banner').getByRole('button', { name: 'Esconder valores' }).click();
  await expect(composition).not.toContainText(/R\$\s*-?\d|\d,\d{2}(?!\d|%)/);
});

test('confere as duas fontes da mesma competência sem combinar documentos divergentes', async ({ page }) => {
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  await page.getByRole('tab', { name: 'Ficha anual', exact: true }).click();
  const section = page.getByRole('region', { name: 'Ficha financeira anual', exact: true });
  const input = section.getByLabel('Selecionar ficha financeira anual em PDF');
  await input.setInputFiles({ name: 'anual-ficticia.pdf', mimeType: 'application/pdf', buffer: annualFixture() });
  const group = section.getByRole('group', { name: 'Conferir ficha com contracheque' });
  const monthly = group.getByLabel('Selecionar contracheque mensal para conferência');
  const choose = (buffer: Buffer) => monthly.setInputFiles({ name: 'mensal-ficticio.pdf', mimeType: 'application/pdf', buffer });
  await choose(fixture());
  await expect(group.getByRole('alert')).toContainText('não pertence ao ano');
  await choose(fixture({ annualCase: 'same' }));
  const confirm = group.getByRole('checkbox');
  await expect(confirm).not.toBeChecked();
  await expect(group.getByText(/Totais e rubricas coincidem/)).toHaveCount(0);
  await confirm.check();
  await expect(group.getByRole('status')).toContainText(/coincidem em 02\/2031.*4\.100,00/);
  await choose(fixture({ annualCase: 'different' }));
  await expect(confirm).not.toBeChecked();
  await confirm.check();
  await expect(group.getByRole('alert')).toContainText('não foram combinados');
  await expect(group.getByText('Os totais coincidem, mas há diferença nas rubricas.')).toBeVisible();
  await expect(group.getByRole('list', { name: 'Rubricas divergentes' })).toContainText('900002');
  await expect(group.getByRole('list', { name: 'Rubricas divergentes' })).toContainText('900006');
  await page.getByRole('banner').getByRole('button', { name: 'Esconder valores' }).click();
  await expect(group).not.toContainText(/R\$\s*-?\d|\d,\d{2}(?!\d|%)/);
});

test('lê três PDFs em fila, um deles inválido, sem salvar nada sozinho', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/remuneracao');
  await dismissOnboardingIfPresent(page);
  const section = page.getByRole('region', { name: 'Contracheque mensal', exact: true });
  const writes: string[] = [];
  page.on('request', request => { if (/save_my_monthly_payroll/.test(request.url())) writes.push(request.url()); });
  await section.getByLabel('Selecionar contracheque mensal em PDF').setInputFiles([
    { name: 'setembro.pdf', mimeType: 'application/pdf', buffer: fixture() },
    { name: 'quebrado.pdf', mimeType: 'application/pdf', buffer: Buffer.from('isto não é um PDF') },
    { name: 'agosto.pdf', mimeType: 'application/pdf', buffer: fixture({ prior: true }) },
  ]);
  const queue = section.getByRole('region', { name: 'Contracheques escolhidos' });
  await expect(queue.getByText('2 de 3 arquivos lidos.')).toBeVisible();
  const items = queue.getByRole('list', { name: 'Arquivos da fila' }).locator(':scope > li');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('08/2030');
  await expect(items.nth(1)).toContainText('09/2030');
  await expect(items.nth(2)).toContainText('quebrado.pdf');
  await items.nth(0).getByRole('button', { name: /Conferir 08\/2030/ }).click();
  await expect(items.nth(0).getByText(/Salario de teste/i).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(writes).toEqual([]);
});

test('HT11 · da ficha de janeiro a junho ao saldo de dezembro sem repetir o extra', async ({ page }) => {
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Remuneração', exact: true }).click();
  await page.getByRole('tab', { name: 'Ficha anual', exact: true }).click();
  const section = page.getByRole('region', { name: 'Ficha financeira anual', exact: true });
  await section.getByLabel('Selecionar ficha financeira anual em PDF').setInputFiles({
    name: 'seis-meses.pdf', mimeType: 'application/pdf', buffer: annualFixture(false, true),
  });
  const composition = section.getByRole('region', { name: 'Composição dos proventos' });
  await composition.getByText('Composição dos proventos', { exact: true }).click();
  await composition.getByLabel(/Tipo de provento: 900001/).selectOption('regular');
  await composition.getByLabel(/Tipo de provento: 900002/).selectOption('extra');
  await section.getByText('Revisar os proventos do ano', { exact: true }).click();
  for (const code of ['900001', '900002']) {
    await section.getByLabel(new RegExp('Tributação do provento: ' + code)).selectOption('taxable');
  }
  await section.getByText('Revisar os descontos do ano', { exact: true }).click();
  await section.getByLabel(/Tipo de desconto para o IR: 900003/).selectOption('withheld');
  await section.getByRole('button', { name: 'Simular o ajuste anual na aba Imposto de Renda' }).click();

  await page.getByText('Simular até dezembro de 2026', { exact: true }).click();
  await expect(page.getByText('Restituição estimada', { exact: true })).toHaveCount(0);
  const salary = page.getByLabel('Salário tributável fixo por mês');
  await expect(salary).toHaveValue('8.000,00');
  await page.getByLabel('IR retido previsto por mês').fill('900,00');
  await page.getByLabel('Previdência oficial prevista por mês').fill('0');
  const confirm = page.getByLabel(/Conferi a ficha e os valores/);
  const refund = page.getByText(/Restituição no cenário de dezembro/);
  await expect(refund).toHaveCount(0);
  await confirm.check();
  // 96.100 anuais, 10.800 retidos e 10.671,84 de imposto.
  await expect(refund).toContainText('128,16');
  const includeExtra = page.getByLabel('Incluir extras tributáveis previstos até dezembro');
  await includeExtra.check();
  await expect(refund).toHaveCount(0);
  await page.getByLabel('Total de extras tributáveis').fill('2.000,00');
  await page.getByLabel('IR retido sobre os extras').fill('200,00');
  await expect(confirm).toHaveCount(0);
  await page.getByLabel('Previdência oficial sobre os extras').fill('0');
  await confirm.check();
  await expect(page.getByText(/Imposto a pagar no cenário de dezembro/)).toContainText('221,84');
  await expect(page.getByText(/Para cobrir esse saldo/)).toContainText('36,98');
  const [withExtras] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar cenário confirmado (TXT)' }).click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await withExtras.createReadStream()) chunks.push(Buffer.from(chunk));
  expect(Buffer.concat(chunks).toString('utf8')).toMatch(/Extras futuros somados uma vez.*2\.000,00.*200,00/);
  await includeExtra.uncheck();
  await expect(confirm).not.toBeChecked();
  await confirm.check();
  await expect(refund).toContainText('128,16');
  const exportScenario = page.getByRole('button', { name: 'Baixar cenário confirmado (TXT)' });
  const [download] = await Promise.all([page.waitForEvent('download'), exportScenario.click()]);
  expect(download.suggestedFilename()).toBe('irpf-2026-cenario.txt');
  const stream = await download.createReadStream();
  const parts: Buffer[] = [];
  for await (const part of stream) parts.push(Buffer.from(part));
  const memory = Buffer.concat(parts).toString('utf8');
  expect(memory).toContain('6 meses da ficha e 6 projetados');
  expect(memory).toContain('8.000,00');
  expect(memory).toContain('128,16');
  expect(memory).not.toMatch(/seis-meses\.pdf|900001|900002|900003/);
  await page.getByRole('button', { name: 'Manter cenário para comparar' }).click();
  await salary.fill('10.000,00');
  await expect(confirm).not.toBeChecked();
  await expect(exportScenario).toHaveCount(0);
  await expect(refund).toHaveCount(0);
  await confirm.check();
  await expect(page.getByText(/Imposto a pagar no cenário de dezembro/)).toContainText('3.171,84');
  const nextSteps = page.getByRole('complementary', { name: 'Seu próximo passo no Imposto de Renda' });
  const reserve = page.locator('p').filter({ hasText: 'Próximo passo do cenário confirmado.' });
  await expect(nextSteps).toBeVisible();
  await expect(reserve).toContainText('528,64');
  const originalViewport = page.viewportSize();
  if (originalViewport) {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(nextSteps).toBeVisible();
    await expect(reserve).toBeVisible();
    await page.setViewportSize(originalViewport);
  }
  await expect(page.getByText(/Saldos simulados entre/)).toHaveText(/128,16 a restituir.*3.171,84 a pagar/);
  const warning = page.getByText(/Um cenário indica restituição/);
  await expect(warning).toBeVisible();
  await page.getByLabel('IR retido previsto por mês').fill('1.500,00');
  await expect(page.getByText(/Saldos simulados entre/)).toHaveCount(0);
  await confirm.check();
  await expect(refund).toContainText('428,16');
  await expect(warning).toHaveCount(0);
  await page.getByRole('button', { name: 'Remover cenário 1' }).click();
  await expect(page.getByRole('region', { name: 'Comparação de cenários' })).toHaveCount(0);
  await expect(page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)')).toHaveValue('48.100,00');

  // A simulação confirmada não pode substituir os dados parciais no TXT do ajuste.
  await page.locator('summary').filter({ hasText: 'Detalhes do resultado' }).click();
  await page.getByRole('button', { name: 'Memória de cálculo', exact: true }).click();
  const [partial] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar ajuste informado (TXT)' }).click(),
  ]);
  expect(partial.suggestedFilename()).toBe('irpf-2026-ajuste.txt');
  const partialChunks: Buffer[] = [];
  for await (const chunk of await partial.createReadStream()) partialChunks.push(Buffer.from(chunk));
  const report = Buffer.concat(partialChunks).toString('utf8');
  expect(report).toContain('Ficha com meses faltantes');
  expect(report).toContain('saldo anual omitido');
  expect(report).toContain('Não apura regimes separados em bolsa ou ganho de capital');
  expect(report).toContain('Separado do ajuste • 13º informado');
  expect(report).not.toMatch(/Cenário de dezembro|Restituição estimada|Imposto a pagar estimado|Saldo estimado zero/);
});

test('empréstimo novo no contracheque entra em Dívidas com um toque e não se repete', async ({ page, account }) => {
  const shot = async (name: string, target: Locator) => {
    if (process.env.QF_SHOTS) await target.screenshot({ path: `${process.env.QF_SHOTS}/${name}.png` });
  };
  await account.seedAccount('Conta Teste');
  await page.goto('/#/remuneracao');
  await dismissOnboardingIfPresent(page);
  const input = page.getByLabel('Selecionar contracheque mensal em PDF');
  await input.setInputFiles({ name: 'novo.pdf', mimeType: 'application/pdf', buffer: fixture() });
  const loans = page.getByRole('region', { name: 'Consignados em Dívidas' });
  await expect(loans).toContainText('2 de 6');
  for (const [name, width] of [['celular', 390], ['notebook', 1366], ['computador', 1920]] as const) {
    await page.setViewportSize({ width, height: 900 });
    expect(await loans.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await shot(`emprestimo-novo-${name}`, loans);
  }
  await loans.getByRole('button', { name: 'Cadastrar em Dívidas' }).click();
  await expect(loans).toContainText('cadastrado em Dívidas');
  // 4 parcelas de 500,08 que faltam.
  expect(await account.rows('debts')).toMatchObject([{ name: 'Desconto de teste (rubrica 200001)', remaining_cents: 200_032, installments: 6, paid_installments: 2 }]);

  await page.reload();
  await input.setInputFiles({ name: 'novo.pdf', mimeType: 'application/pdf', buffer: fixture() });
  await expect(loans).toContainText('já estão em Dívidas');
  await expect(loans.getByRole('button', { name: 'Cadastrar em Dívidas' })).toHaveCount(0);

  await page.goto('/#/debts');
  await page.getByRole('button', { name: 'Adicionar Dívida' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Adicionar dívida' });
  await dialog.getByLabel('Valor da parcela (R$)').fill('500,00');
  await dialog.getByLabel('Nº de parcelas').fill('48');
  await dialog.getByLabel('Vem descontado no contracheque').check();
  for (const [name, width] of [['celular', 390], ['notebook', 1366], ['computador', 1920]] as const) {
    await page.setViewportSize({ width, height: 900 });
    if (process.env.QF_SHOTS) await page.screenshot({ path: `${process.env.QF_SHOTS}/cadastro-${name}.png` });
  }
});

test('contrato do banco em PDF vira dívida com o saldo sem juros futuros', async ({ page, account }) => {
  await account.seedAccount('Conta Teste');
  await page.goto('/#/debts');
  await dismissOnboardingIfPresent(page);
  const today = new Date().toISOString().slice(0, 10);
  const read = async () => {
    await page.getByRole('button', { name: 'Ler contrato' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ler contrato do banco' });
    await dialog.getByLabel(/Planilha de Evolução/).setInputFiles({
      name: 'contrato.pdf', mimeType: 'application/pdf', buffer: textPdf(fakeContract({ payment: 'Débito em conta', asOf: today, postponed: 3 })),
    });
    await expect(dialog).toContainText('400,00');
    return dialog;
  };
  const dialog = await read();
  await dialog.getByRole('button', { name: 'Cadastrar em Dívidas' }).click();
  await expect(dialog).toContainText('Empréstimo cadastrado');
  const [debt] = await account.rows('debts');
  expect(debt).toMatchObject({ total_cents: 106_000, installments: 12, paid_installments: 8 });
  expect(debt!.remaining_cents).toBe(38_077);

  // Ler de novo reconhece a dívida em vez de cadastrar outra.
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  const again = await read();
  await expect(again).toContainText('já está com os números deste contrato');
  await expect(again.getByRole('button', { name: 'Cadastrar em Dívidas' })).toHaveCount(0);
  for (const [name, width] of [['celular', 390], ['notebook', 1366], ['computador', 1920]] as const) {
    await page.setViewportSize({ width, height: 900 });
    expect(await again.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.QF_SHOTS) await page.screenshot({ path: `${process.env.QF_SHOTS}/contrato-${name}.png` });
  }
});

test('demonstrativo da casa mostra os números do banco e pede o cadastro quando falta', async ({ page, account }) => {
  await account.seedAccount('Conta Teste');
  await page.goto('/#/debts');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Ler contrato' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ler contrato do banco' });
  await dialog.getByLabel(/Demonstrativo de Evolução/).setInputFiles({
    name: 'casa.pdf', mimeType: 'application/pdf', buffer: textPdf(fakeHousing({ asOf: new Date().toISOString().slice(0, 10) })),
  });
  await expect(dialog).toContainText('60.000,00');
  await expect(dialog).toContainText('40 de 100');
  await expect(dialog).toContainText('Nenhum financiamento em Dívidas tem 100 parcelas');
  for (const [name, width] of [['celular', 390], ['notebook', 1366], ['computador', 1920]] as const) {
    await page.setViewportSize({ width, height: 900 });
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.QF_SHOTS) await page.screenshot({ path: `${process.env.QF_SHOTS}/casa-${name}.png` });
  }
});
