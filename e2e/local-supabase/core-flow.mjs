// Fluxo principal no navegador contra um Supabase local descartável: criar,
// importar, excluir, reimportar, excluir por período e abrir com 20 mil lançamentos.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { annualFixture, statement as incomeStatement } from '../helpers/annualFixture.ts';
import { stableTotp } from './totp.mjs';

const status = JSON.parse(readFileSync(process.env.QF_SUPABASE_STATUS_FILE, 'utf8'));
const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = status.env;
const appUrl = new URL(process.env.QF_APP_URL);
assert.match(API_URL, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
assert.ok(['127.0.0.1', 'localhost'].includes(appUrl.hostname), 'Frontend precisa ser local');

const memoryAuth = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
const admin = createClient(API_URL, SERVICE_ROLE_KEY, memoryAuth);
const email = `${randomUUID()}@example.com`;
const password = `Qf-${randomUUID()}`;
const must = ({ data, error }, what) => { assert.equal(error, null, `${what}: ${error?.message}`); return data; };

const created = must(await admin.auth.admin.createUser({ email, password, email_confirm: true }), 'criar conta de teste');
const userId = created.user.id;
must(await admin.from('app_allowed_users').insert({ user_id: userId }), 'liberar conta de teste');

// Autenticador cadastrado pela API; a tela de cadastro é coberta por mfa-ui.mjs.
const client = createClient(API_URL, ANON_KEY, memoryAuth);
must(await client.auth.signInWithPassword({ email, password }), 'entrar');
const factor = must(await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'teste' }), 'cadastrar autenticador');
const secret = factor.totp.secret;
must(await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: await stableTotp(secret) }), 'confirmar autenticador');

const rows = async (filter = q => q) =>
  must(await filter(admin.from('transactions').select('description, deleted_at, date').eq('user_id', userId)), 'ler lançamentos');
const active = async () => (await rows(q => q.is('deleted_at', null))).length;

const browser = await chromium.launch(process.env.QF_CHROMIUM ? { executablePath: process.env.QF_CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(20_000);
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));

// HT13: registrar somente a ocorrência, sem incluir o conteúdo da mensagem no CI.
let fiscalConsoleMatches = 0;
const fiscalMarkers = /Fonte HT14|Pagamento HT14|ficha-ht14\.pdf|informe-ht14\.pdf|comprovante-ht13\.pdf/i;
page.on('console', message => {
  if (fiscalMarkers.test(message.text())) fiscalConsoleMatches += 1;
});

const month = new Date().toLocaleDateString('sv-SE').slice(0, 7);
const statement = {
  name: 'extrato-ficticio.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(`date,description,amount\n${month}-01,Mercado ficticio importado,-17.25\n`),
};
const dialog = page.getByRole('dialog', { name: 'Importar extrato' });
const openReview = async () => {
  await page.getByRole('main').getByRole('region', { name: 'Importar extrato' })
    .getByRole('button', { name: 'Importar arquivo de extrato', exact: true }).click();
  await dialog.locator('input[type="file"]').setInputFiles(statement);
  await dialog.getByRole('button', { name: 'Conferir extrato' }).click();
};
const approveAndImport = async () => {
  const review = page.getByRole('dialog', { name: 'Reconciliação' });
  await review.getByRole('button', { name: /^Aprovar/ }).click();
  await review.getByRole('button', { name: /Salvar 1 transa/ }).click();
  await dialog.getByRole('button', { name: 'Importar 1 transação' }).click();
  await expect(dialog.getByText('Ingestão Concluída', { exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(0);
};
const step = text => console.log(`PASS: ${text}`);

// HT15: usar os mesmos dados salvos e a mesma sessão MFA do HT14.
async function checkAction(label, action) {
  const viewport = page.viewportSize();
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(colorScheme === 'dark');
    for (const width of [320, 390, 768, 1280]) {
      const context = label + ' ' + colorScheme + ' ' + width;
      await page.setViewportSize({ width, height: 800 });
      await expect(action, context).toBeVisible();
      await expect(action, context).toBeEnabled();
      await action.scrollIntoViewIfNeeded();
      await expect.poll(() => action.evaluate(button => {
        const rect = button.getBoundingClientRect();
        return {
          pageFits: document.documentElement.scrollWidth <= window.innerWidth,
          fits: rect.left >= 0 && rect.right <= window.innerWidth && button.scrollWidth <= button.clientWidth,
          target: rect.height >= 44,
        };
      }), { message: context }).toEqual({ pageFits: true, fits: true, target: true });
      await action.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(action, context).not.toBeFocused();
      await page.keyboard.press('Tab');
      await expect(action, context).toBeFocused();
      step('HT15 ' + context + ' px: largura, alvo e foco por teclado.');
    }
  }
  await page.emulateMedia({ colorScheme: null });
  await page.setViewportSize(viewport);
}

try {
  await page.addInitScript(() => localStorage.setItem('theme', 'system'));
  await page.goto(appUrl.href);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar com e-mail' }).click();
  await page.getByLabel('Código do app autenticador').fill(await stableTotp(secret));
  await page.getByRole('button', { name: 'Verificar código' }).click();

  // Criar pela tela de boas-vindas.
  await page.getByRole('button', { name: /Registrar uma transação/ }).click();
  await page.getByPlaceholder('Ex: Supermercado Extra').fill('Despesa ficticia manual');
  await page.getByPlaceholder('0,00').first().fill('150,00');
  await page.getByRole('button', { name: /^(Guardar|Salvar|Confirmar)/ }).first().click();
  await expect.poll(active).toBe(1);
  step('lançamento criado pela tela está no banco.');

  // HT14 parcial: sessão MFA do navegador e banco local descartável, sem mocks.
  await page.getByRole('navigation', { name: 'Módulos do sistema' })
    .getByRole('button', { name: 'Remuneração', exact: true }).click();
  await page.getByRole('tab', { name: 'Imposto de Renda' }).click();
  const year = page.getByLabel('Ano dos rendimentos');
  const count = page.getByRole('textbox', { name: 'Dependentes', exact: true });
  await year.selectOption('2026');
  await expect(count).toBeEnabled();
  await count.fill('2');
  await page.getByRole('button', { name: 'Salvar em 2026', exact: true }).click();
  await expect(page.getByText('Salvo · 2026', { exact: true })).toBeVisible();
  await year.selectOption('2025');
  await expect(count).toBeEnabled();
  await expect(count).toHaveValue('0');
  await year.selectOption('2026');
  await expect(page.getByText('Salvo · 2026', { exact: true })).toBeVisible();
  await expect(count).toHaveValue('2');
  step('HT14 local MFA: dependentes persistem no ano correto.');

  await page.getByLabel('Rendimentos tributáveis no ano (sem o 13º)').fill('96.000,00');
  await page.locator('summary').filter({ hasText: 'Detalhes do resultado' }).click();
  await page.getByRole('button', { name: 'Memória de cálculo', exact: true }).click();
  const [memory] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar ajuste informado (TXT)' }).click(),
  ]);
  assert.equal(memory.suggestedFilename(), 'irpf-2026-ajuste.txt');
  const txt = readFileSync(await memory.path(), 'utf8');
  assert.match(txt, /Tributáveis do ajuste .*96\.000,00/);
  assert.match(txt, /Imposto a pagar estimado .*10\.644,34/);
  step('HT14 local MFA: memória do ajuste de 2026 conferida.');

  await page.getByRole('navigation', { name: 'Módulos do sistema' })
    .getByRole('button', { name: 'Movimentações', exact: true }).click();
  await openReview();
  await approveAndImport();
  await expect.poll(active).toBe(2);
  step('extrato importado.');

  await openReview();
  await expect(dialog.getByRole('region', { name: 'Possíveis duplicatas para revisão' })).toContainText('1 linha para revisar');
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
  assert.equal(await active(), 2);
  step('reimportar o mesmo arquivo não duplica.');

  await page.getByRole('button', { name: 'Excluir movimentação Mercado ficticio importado' }).first().click();
  await page.getByRole('button', { name: 'Apagar', exact: true }).click();
  await expect.poll(active).toBe(1);
  await openReview();
  const question = dialog.getByRole('region', { name: 'Lançamentos que você já excluiu' });
  await expect(question).toContainText('Você já excluiu 1 lançamento deste arquivo.');
  await question.getByRole('button', { name: 'Importar de novo' }).click();
  await approveAndImport();
  await expect.poll(active).toBe(2);
  assert.equal((await rows()).length, 3, 'o excluído continua guardado');
  step('lançamento excluído volta quando a pessoa pede.');

  // Exclusão por período, com senha e código recentes.
  must(await client.auth.signInWithPassword({ email, password }), 'entrar de novo');
  must(await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: await stableTotp(secret) }), 'código');
  const purgeDay = `${month}-01`;
  // A RPC remove também o registro importado excluído; no dia 1,
  // o lançamento manual feito hoje pertence ao mesmo intervalo.
  const beforePurge = await rows();
  const imported = beforePurge.filter(row => row.description === 'Mercado ficticio importado');
  const manual = beforePurge.filter(row => row.description === 'Despesa ficticia manual');
  assert.equal(imported.length, 2);
  assert.ok(imported.every(row => row.date === purgeDay));
  assert.equal(imported.filter(row => row.deleted_at !== null).length, 1);
  assert.equal(manual.length, 1);
  const expectedPurge = 2 + Number(manual[0].date === purgeDay);
  assert.equal(must(await client.rpc('delete_my_transactions', { p_from: purgeDay, p_to: purgeDay }), 'excluir período'), expectedPurge);
  assert.deepEqual(await rows(), beforePurge.filter(row => row.date !== purgeDay));
  const logged = must(await client.from('audit_timeline').select('label').eq('entity', 'transaction_purges'), 'linha do tempo');
  const day = `01/${month.slice(5)}/${month.slice(0, 4)}`;
  assert.deepEqual(logged, [{ label: `${expectedPurge} lançamentos, de ${day} a ${day}` }]);
  step('exclusão por período fica registrada na linha do tempo.');

  // HT14: pagamento sintético do mesmo ano da ficha, sem depender do relógio.
  must(await client.from('transactions').insert({
    user_id: userId, description: 'Pagamento HT14', value_cents: 15000,
    type: 'saida', category: 'Outros', date: '2026-06-10',
  }), 'preparar pagamento sintético');
  const nav = page.getByRole('navigation', { name: 'Módulos do sistema' });
  await nav.getByRole('button', { name: 'Remuneração', exact: true }).click();
  await page.getByRole('tab', { name: 'Ficha anual', exact: true }).click();
  await page.getByLabel('Selecionar ficha financeira anual em PDF').setInputFiles({
    name: 'ficha-ht14.pdf', mimeType: 'application/pdf', buffer: annualFixture(false, false, true),
  });
  await page.getByLabel('Fonte pagadora', { exact: true }).fill('Fonte HT14');
  await page.getByLabel(/Confirmei que a ficha é minha/).check();
  await page.getByRole('button', { name: 'Salvar 12 meses' }).click();
  await expect(page.getByText(/Ficha de 2026 concluída no histórico/)).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Voltar às folhas salvas' }).click();
  await expect(page.getByText(/12 de 12 competências salvas em 2026/)).toBeVisible();
  step('HT14 local MFA: ficha salva e reaberta com 12 competências.');

  await page.getByText('Composição dos proventos', { exact: true }).click();
  await page.getByLabel(/Tipo de provento: 900001/).selectOption('regular');
  await page.getByLabel(/Tipo de provento: 900002/).selectOption('extra');
  await page.getByText(/Preparar Imposto de Renda · 2026/).click();
  await page.getByText('Revisar os proventos do ano', { exact: true }).click();
  for (const code of ['900001', '900002']) {
    await page.getByLabel(new RegExp('Tributação do provento: ' + code)).selectOption('taxable');
  }
  await page.getByText('Revisar os descontos do ano', { exact: true }).click();
  await page.getByLabel(/Tipo de desconto para o IR: 900003/).selectOption('withheld');
  const simulate = page.getByRole('button', { name: 'Simular o ajuste anual na aba Imposto de Renda' });
  await checkAction('Ficha salva', simulate);
  await simulate.press('Enter');
  await expect(count).toHaveValue('2');
  const doc = await browser.newPage();
  await doc.setContent(incomeStatement('11.111.111/0001-11', '96.100,00', '10.800,00'));
  const informe = await doc.pdf();
  await doc.close();
  await page.getByLabel('Conferir com os informes em PDF').setInputFiles({
    name: 'informe-ht14.pdf', mimeType: 'application/pdf', buffer: informe,
  });
  await expect(page.getByRole('status').filter({ hasText: /^Confere com a tela\./ })).toBeVisible();
  step('HT14 local MFA: informe conciliado com a ficha.');

  await page.locator('summary').filter({ hasText: 'Conferir saúde e educação' }).click();
  await page.getByText('Buscar um pagamento', { exact: true }).click();
  await page.getByPlaceholder('Ex.: 350,00').fill('Pagamento HT14');
  await page.getByRole('button', { name: 'Revisar como saúde' }).click();
  await page.getByLabel(/Conferência de Pagamento HT14/).selectOption({ label: 'Titular' });
  await page.getByLabel(/Usar na simulação. Conferi elegibilidade/).check();
  await expect(page.getByText(/Na simulação: 1 pagamento/)).toContainText('150,00');
  await page.locator('summary').filter({ hasText: 'Detalhes do resultado' }).click();
  await page.getByRole('button', { name: 'Memória de cálculo', exact: true }).click();
  const exportTxt = page.getByRole('button', { name: 'Baixar ajuste informado (TXT)' });
  await checkAction('Ajuste anual', exportTxt);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exportTxt.press('Enter'),
  ]);
  const result = readFileSync(await download.path(), 'utf8');
  assert.match(result, /Tributáveis do ajuste .*96\.100,00/);
  assert.match(result, /Retenção compensável .*10\.800,00/);
  assert.match(result, /Restituição estimada .*128,16/);
  assert.match(result, /[Ss]aúde .*150,00/);
  step('HT14 local MFA: pagamento conferido e restituição de 128,16 no TXT.');
  await nav.getByRole('button', { name: 'Movimentações', exact: true }).click();
  await expect(page.getByPlaceholder(/^Descrição, valor/)).toBeVisible();

  // HT13: duas sessões AAL2 da conta sintética enviam a mesma competência.
  const secondSession = createClient(API_URL, ANON_KEY, memoryAuth);
  must(await secondSession.auth.signInWithPassword({ email, password }), 'abrir segunda sessão');
  must(await secondSession.auth.mfa.challengeAndVerify({ factorId: factor.id, code: await stableTotp(secret) }), 'confirmar segunda sessão');
  const payload = {
    p_expected_user_id: userId,
    p_source_label: 'Fonte sintética HT13',
    p_competence: '2037-01-01',
    p_gross_cents: 500000,
    p_withheld_cents: 100000,
    p_net_cents: 400000,
    p_confirmed: true,
    p_rubrics: [
      { code: 'P01', label: 'Provento fictício', nature: 'earning', amount_cents: 500000 },
      { code: 'D01', label: 'Desconto fictício', nature: 'withholding', amount_cents: 100000 },
    ],
  };
  const submissions = await Promise.all([
    client.rpc('save_my_monthly_payroll', payload),
    secondSession.rpc('save_my_monthly_payroll', payload),
  ]);
  const results = submissions.map(response => {
    const data = must(response, 'gravação concorrente da folha');
    assert.equal(data.length, 1);
    return data[0];
  });
  assert.deepEqual(results.map(row => row.result).sort(), ['already_saved', 'saved']);
  assert.ok(results[0].record_id);
  assert.equal(results[0].record_id, results[1].record_id);
  assert.deepEqual(results.map(row => row.revision), [1, 1]);
  step('HT13 local MFA: dois envios da mesma folha retornaram uma única revisão.');

  // HT13: Storage real somente na instância descartável validada acima.
  const receiptPath = userId + '/comprovante-ht13.pdf';
  const bucket = client.storage.from('comprovantes');
  const otherEmail = randomUUID() + '@example.com';
  const otherPassword = 'Qf-' + randomUUID();
  const otherUser = must(await admin.auth.admin.createUser({
    email: otherEmail, password: otherPassword, email_confirm: true,
  }), 'criar segundo titular sintético').user.id;
  try {
    must(await admin.from('app_allowed_users').insert({ user_id: otherUser }), 'liberar segundo titular');
    const other = createClient(API_URL, ANON_KEY, memoryAuth);
    must(await other.auth.signInWithPassword({ email: otherEmail, password: otherPassword }), 'entrar como segundo titular');
    const otherFactor = must(await other.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'teste' }), 'cadastrar segundo autenticador');
    must(await other.auth.mfa.challengeAndVerify({
      factorId: otherFactor.id, code: await stableTotp(otherFactor.totp.secret),
    }), 'confirmar segundo autenticador');
    const aal1 = createClient(API_URL, ANON_KEY, memoryAuth);
    must(await aal1.auth.signInWithPassword({ email, password }), 'abrir sessão sem segundo fator');

    must(await bucket.upload(receiptPath, informe, { contentType: 'application/pdf' }), 'enviar comprovante sintético');
    assert.equal((await fetch(bucket.getPublicUrl(receiptPath).data.publicUrl)).ok, false, 'comprovante público');
    for (const restricted of [aal1, other]) {
      const privateBucket = restricted.storage.from('comprovantes');
      assert.ok((await privateBucket.download(receiptPath)).error, 'download fora da permissão');
      assert.ok((await privateBucket.createSignedUrl(receiptPath, 300)).error, 'link assinado fora da permissão');
    }
    const downloaded = must(await bucket.download(receiptPath), 'baixar como titular AAL2');
    assert.ok(Buffer.from(await downloaded.arrayBuffer()).equals(informe), 'arquivo diferente do comprovante sintético');
    must(await bucket.remove([receiptPath]), 'excluir comprovante como titular');
    assert.ok((await bucket.download(receiptPath)).error, 'comprovante ainda acessível após exclusão');
    step('HT13 local MFA: comprovante privado, bloqueado para AAL1 e outro titular e removido pelo dono.');
  } finally {
    await admin.storage.from('comprovantes').remove([receiptPath]);
    await admin.auth.admin.deleteUser(otherUser);
  }

  // 20 mil lançamentos em cinco anos.
  const TOTAL = 20_000;
  const bulk = Array.from({ length: TOTAL }, (_, i) => {
    const date = new Date(Date.now() - (i % 1825) * 86_400_000).toLocaleDateString('sv-SE');
    return { user_id: userId, description: `Lancamento ficticio ${i}`, value_cents: 100 + (i % 9000),
      type: i % 5 ? 'saida' : 'entrada', category: i % 3 ? 'Alimentação' : 'Transporte', date };
  });
  for (let i = 0; i < TOTAL; i += 1000) must(await admin.from('transactions').insert(bulk.slice(i, i + 1000)), 'semear');
  let accountReads = 0;
  page.on('request', request => { if (new URL(request.url()).pathname.endsWith('/rest/v1/accounts')) accountReads += 1; });
  const started = Date.now();
  await page.reload();
  const summary = page.getByRole('main').getByRole('region', { name: 'Resumo do período' });
  await expect(summary.getByText(/\d+ lançamentos/).first()).toBeVisible({ timeout: 30_000 });
  const opened = Date.now() - started;
  assert.ok(opened < 15_000, `Movimentações demorou ${opened} ms com ${TOTAL} lançamentos`);
  // Com o histórico chegando, a busca precisa continuar respondendo.
  const search = page.getByPlaceholder(/^Descrição, valor/);
  const typed = Date.now();
  await search.fill('ficticio 3650');
  await expect(page.getByText('Lancamento ficticio 3650', { exact: true }).first()).toBeVisible({ timeout: 90_000 });
  const searched = Date.now() - typed;
  // Os 20 mil eventos do banco não podem virar 20 mil consultas de saldo.
  assert.ok(accountReads < 400, `${accountReads} leituras de contas durante a carga`);
  step(`Movimentações abriu em ${opened} ms e a busca achou um item do histórico em ${searched} ms, com ${TOTAL} lançamentos.`);

  assert.equal(fiscalConsoleMatches, 0, 'Console exibiu marcadores dos dados fiscais sintéticos');
  step('HT13 local MFA: console sem os marcadores fiscais inspecionados.');
  assert.deepEqual(pageErrors, []);
} catch (error) {
  if (process.env.QF_SCREENSHOT) await page.screenshot({ path: process.env.QF_SCREENSHOT, fullPage: true });
  throw error;
} finally {
  await browser.close();
  await admin.auth.admin.deleteUser(userId);
}
