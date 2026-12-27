// Fluxo principal no navegador contra um Supabase local descartável: criar,
// importar, excluir, reimportar, excluir por período e abrir com 20 mil lançamentos.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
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
  must(await filter(admin.from('transactions').select('description, deleted_at').eq('user_id', userId)), 'ler lançamentos');
const active = async () => (await rows(q => q.is('deleted_at', null))).length;

const browser = await chromium.launch(process.env.QF_CHROMIUM ? { executablePath: process.env.QF_CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(20_000);
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));

const month = new Date().toLocaleDateString('sv-SE').slice(0, 7);
const statement = {
  name: 'extrato-ficticio.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(`date,description,amount\n${month}-01,Mercado ficticio importado,-17.25\n`),
};
const dialog = page.getByRole('dialog', { name: 'Importar extrato' });
const openReview = async () => {
  await page.getByRole('main').getByRole('region', { name: 'Conferência mensal' })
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

try {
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
  const count = page.getByLabel('Dependentes', { exact: true });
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
  assert.equal(must(await client.rpc('delete_my_transactions', { p_from: `${month}-01`, p_to: `${month}-01` }), 'excluir período'), 2);
  const logged = must(await client.from('audit_timeline').select('label').eq('entity', 'transaction_purges'), 'linha do tempo');
  const day = `01/${month.slice(5)}/${month.slice(0, 4)}`;
  assert.deepEqual(logged, [{ label: `2 lançamentos, de ${day} a ${day}` }]);
  step('exclusão por período fica registrada na linha do tempo.');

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

  assert.deepEqual(pageErrors, []);
} catch (error) {
  if (process.env.QF_SCREENSHOT) await page.screenshot({ path: process.env.QF_SCREENSHOT, fullPage: true });
  throw error;
} finally {
  await browser.close();
  await admin.auth.admin.deleteUser(userId);
}
