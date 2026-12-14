import { expect, test } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

function fixture({ short = false, differentNet = false, prior = false } = {}) {
  const contents = (cells: [number, number, string][]) => cells.map(
    ([x, y, text]) => `BT /F1 10 Tf 1 0 0 1 ${x} ${y} Tm (${text}) Tj ET`,
  ).join('\n') + '\n';
  const label: [number, number, string][] = [[48, 700, 'PROVENTOS/DESCONTOS'], [325, 700, 'QTDE'], [548, 700, 'VALOR']];
  const pages = [
    contents([
      [48, 810, 'CONTRACHEQUE FICTICIO - SOMENTE TESTE'],
      [48, 770, 'Referencia'], [48, 758, prior ? '08/2030' : '09/2030'],
      [48, 740, 'Nome Servidor'], [48, 728, 'Cadastro Ficticio Nao Exibir'],
      ...label,
      [48, 674, '100001 Salario de teste'], [325, 674, '1'], [548, 674, prior ? '5.040,10' : '5.240,10'],
      [48, 654, '100002 Adicional de teste'], [548, 654, '120,03'],
      [48, 644, 'de atividade ficticia'],
    ]),
    contents([
      ...label,
      ...(!short ? [[48, 674, '200001 Desconto de teste'], [325, 674, '2 de 6'], [548, 674, '500,08']] as [number, number, string][] : []),
      [48, 620, 'Rendimentos'], [225, 620, 'Descontos'], [390, 620, 'Liquido'],
      [48, 608, prior ? '5.160,13' : '5.360,13'], [225, 608, '500,08'], [390, 608, differentNet ? '4.860,04' : prior ? '4.660,05' : '4.860,05'],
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
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Planejamento', exact: true }).click();
  const section = page.getByRole('region', { name: 'Remuneração', exact: true });
  const fileInput = section.getByLabel('Selecionar contracheque em PDF');
  const writes: string[] = [];
  page.on('request', request => {
    const data = request.postData() ?? '';
    if (/application\/pdf|%PDF-|4\.860,05|Cadastro Ficticio Nao Exibir/.test(`${request.headers()['content-type'] ?? ''} ${data}`)) writes.push(request.method());
  });
  const select = (buffer: Buffer) => fileInput.setInputFiles({ name: 'teste-rhnet.pdf', mimeType: 'application/pdf', buffer });

  await select(fixture());
  await expect(section.getByRole('status')).toHaveText('Totais conferidos até o centavo.');
  await expect(section.getByText('09/2030')).toBeVisible();
  await expect(section.getByText(/^R\$\s*4\.860,05$/)).toBeVisible();
  await expect(section.getByText(/Adicional de teste de atividade ficticia/)).toBeVisible();
  await expect(section.getByText(/Desconto de teste.*2 de 6/)).toBeVisible();
  await expect(section.getByText(/Cadastro Ficticio/)).toHaveCount(0);
  expect(writes).toEqual([]);

  for (const pdf of [fixture({ short: true }), fixture({ differentNet: true })]) {
    await select(pdf);
    await expect(section.getByRole('alert')).toContainText('Não foi possível conferir todas as rubricas');
    await expect(section.getByRole('list', { name: 'Rubricas conferidas' })).toHaveCount(0);
  }

  await select(fixture());
  await expect(section.getByRole('status')).toHaveText('Totais conferidos até o centavo.');
  await page.getByRole('banner').getByRole('button', { name: 'Ativar modo privacidade' }).click();
  await expect(section.getByRole('list', { name: 'Rubricas conferidas' })).toHaveCount(0);
  await page.getByRole('banner').getByRole('button', { name: 'Desativar modo privacidade' }).click();
  await expect(section.getByRole('list', { name: 'Rubricas conferidas' })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('explica o líquido entre meses apenas com confirmação e apaga comparação ao trocar o PDF', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Planejamento', exact: true }).click();
  const section = page.getByRole('region', { name: 'Remuneração', exact: true });
  const input = section.getByLabel('Selecionar contracheque em PDF');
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
  await page.getByRole('banner').getByRole('button', { name: 'Ativar modo privacidade' }).click();
  await expect(impacts).toHaveCount(0);
});

test('categoriza desconto em folha na prévia e descarta a escolha ao trocar ou limpar o PDF', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Planejamento', exact: true }).click();
  const section = page.getByRole('region', { name: 'Remuneração', exact: true });
  const input = section.getByLabel('Selecionar contracheque em PDF');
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
  await page.getByRole('banner').getByRole('button', { name: 'Ativar modo privacidade' }).click();
  await expect(group).toHaveCount(0);
  await page.getByRole('banner').getByRole('button', { name: 'Desativar modo privacidade' }).click();
  await input.setInputFiles(pdf());
  await expect(category).toHaveValue('');
  expect(writes).toEqual([]);
});
