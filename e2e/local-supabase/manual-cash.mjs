import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { chromium, expect } from '@playwright/test';
import { stableTotp } from './totp.mjs';

const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = JSON.parse(process.env.QF_LOCAL_SUPABASE ?? '{}');
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(API_URL ?? '') || !ANON_KEY || !SERVICE_ROLE_KEY) {
  throw new Error('A homologação exige uma instância Supabase de loopback e chaves somente locais.');
}
const auth = { autoRefreshToken: false, persistSession: false };
const admin = createClient(API_URL, SERVICE_ROLE_KEY, { auth });
const credentials = { email: `caixa-${randomUUID()}@example.com`, password: randomUUID() };
function check({ data, error }, step) {
  if (error) throw new Error(`${step}: ${error.code ?? error.status ?? 'erro'} ${error.message}`);
  return data;
}
const { user } = check(await admin.auth.admin.createUser({ ...credentials, email_confirm: true }), 'Criar usuário fictício');
// Trava de acesso (migration 20261217140000): libera a conta de teste.
check(await admin.from('app_allowed_users').insert({ user_id: user.id }), 'Liberar usuário fictício');
const owner = createClient(API_URL, ANON_KEY, { auth });
const browser = await chromium.launch(process.env.QF_CHROMIUM ? {
  executablePath: process.env.QF_CHROMIUM, args: ['--no-sandbox'],
} : {});
try {
  check(await owner.auth.signInWithPassword(credentials), 'Entrar como usuário fictício');
  const factor = check(await owner.auth.mfa.enroll({ factorType: 'totp' }), 'Inscrever fator fictício');
  check(await owner.auth.mfa.challengeAndVerify({
    factorId: factor.id, code: await stableTotp(factor.totp.secret),
  }), 'Verificar fator fictício');
  const { session } = check(await owner.auth.getSession(), 'Ler sessão local');
  assert(session);
  const rows = check(await owner.from('accounts').insert([
    { name: 'Corrente fictícia', type: 'corrente', balance_cents: 130000, opening_date: '2020-01-01' },
    { name: 'Reserva fictícia', type: 'poupanca', balance_cents: 500000, opening_date: '2020-01-01' },
    { name: 'Cartão fictício', type: 'cartao', balance_cents: -15000, opening_date: '2020-01-01' },
  ]).select('id, type'), 'Cadastrar três contas fictícias');
  const bank = rows.find(a => a.type === 'corrente');
  assert(bank);
  check(await owner.from('transactions').insert({
    description: 'Entrada fictícia para a comparação', value_cents: 1000, type: 'entrada',
    category: 'Teste', date: new Date().toLocaleDateString('sv-SE'), account_id: bank.id,
  }).select('id').single(), 'Criar entrada para distinguir saldo calculado de abertura');
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const websocketMessages = [];
  let postgresSubscribed = false;
  let postgresError = false;
  let observedChangeFrames = 0;
  page.on('websocket', socket => {
    socket.on('framesent', ({ payload }) => websocketMessages.push(String(payload)));
    socket.on('framereceived', ({ payload }) => {
      const decoded = String(payload);
      if (decoded.includes('system') && decoded.includes('postgres_changes')) {
        if (decoded.includes('Subscribed to PostgreSQL') && decoded.includes('"ok"')) postgresSubscribed = true;
        if (decoded.includes('"error"')) postgresError = true;
      }
      if (!decoded.includes('system') && !decoded.includes('phx_reply') && decoded.includes('postgres_changes')) {
        observedChangeFrames += 1;
      }
    });
  });
  await page.goto('http://127.0.0.1:4186/e2e/local-supabase/manual-cash.html');
  await page.waitForFunction(() => typeof window.signInSyntheticCashUser === 'function');
  await page.evaluate(tokens => window.signInSyntheticCashUser(tokens), {
    access_token: session.access_token, refresh_token: session.refresh_token,
  });
  // A primeira carga não comprova que o canal já terminou de assinar.
  try {
    await expect.poll(() => postgresSubscribed, { timeout: 90000 }).toBe(true);
  } catch (error) {
    console.error(`Realtime status: canal de contas enviado=${websocketMessages.some(s => s.includes('accounts:'))}; erro da inscrição Postgres=${postgresError}.`);
    throw error;
  }
  assert(websocketMessages.some(s => s.includes('accounts:')));
  console.log('PASS: servidor confirmou inscrição no Postgres Changes, não só abertura do canal.');
  // A confirmação da inscrição não prova que o fluxo de alterações já existe: no
  // Realtime local frio, o slot lógico temporário é criado em paralelo à inscrição
  // e só captura o que for gravado depois dele. Uma gravação logo após a confirmação
  // pode se perder para sempre (0 quadros, não atraso). Antes de exigir que a tela
  // reaja, prove que o servidor já entrega alterações: regrave o nome da conta (sem
  // mudar saldo) até um quadro chegar. As verificações seguintes continuam estritas.
  const probeDeadline = Date.now() + 60000;
  let probeWrites = 0;
  while (observedChangeFrames === 0 && Date.now() < probeDeadline) {
    check(await owner.from('accounts').update({ name: 'Corrente fictícia' }).eq('id', bank.id), 'Sondar fluxo do Realtime');
    probeWrites += 1;
    await expect.poll(() => observedChangeFrames, { timeout: 2000 }).toBeGreaterThan(0).catch(() => {});
  }
  if (observedChangeFrames === 0) {
    throw new Error(`Realtime local não entregou nenhuma alteração após ${probeWrites} gravações de sonda; ambiente, não a tela.`);
  }
  console.log(`PASS: fluxo de alterações do Realtime entregando (sonda após ${probeWrites} gravação/ões).`);
  const totals = page.getByRole('region', { name: 'Resumo das contas' });
  await expect(totals.getByText(/6\.160,00/)).toBeVisible();
  await page.getByLabel('Opções de Corrente fictícia').click();
  await page.getByRole('button', { name: 'Comparar extrato de Corrente fictícia' }).click();
  const compare = page.getByRole('form', { name: 'Comparação de saldo de Corrente fictícia' });
  const accountDate = await page.evaluate(() => new Date().toLocaleDateString('sv-SE'));
  await compare.getByLabel('Data do extrato').fill(accountDate);
  await compare.getByLabel('Saldo do extrato (R$)').fill('1.360,00');
  await compare.getByRole('button', { name: 'Comparar saldos' }).click();
  await expect(compare.getByRole('status')).toContainText(/Calculado:.*1.310,00/);
  await expect(compare.getByRole('status')).toContainText(/Diferença a conferir.*50,00/);
  const original = check(await owner.from('accounts').select('balance_cents').eq('id', bank.id).single(), 'Conferir saldo original da conta');
  assert.equal(Number(original.balance_cents), 130000);
  await page.getByRole('button', { name: 'Fechar comparação de Corrente fictícia' }).click();
  console.log('PASS: comparação com extrato usa o saldo calculado, mostra a diferença e não grava saldo.');
  const panel = page.getByRole('region', { name: 'Conferência de caixa' });
  const open = panel.getByRole('button', { name: 'Conferir saldo disponível (teste local)' });
  const receipt = panel.getByText(/850,00 disponíveis/);
  async function confirm() {
    await open.click();
    await panel.getByRole('group', { name: 'Corrente fictícia' }).getByRole('combobox').selectOption('daily-cash');
    await panel.getByRole('group', { name: 'Reserva fictícia' }).getByRole('combobox').selectOption('excluded');
    await panel.getByLabel('Disponível no banco (R$)').fill('850,00');
    await panel.getByRole('checkbox').check();
    await panel.getByRole('button', { name: 'Confirmar caixa' }).click();
    await expect(receipt).toBeVisible();
  }
  await confirm();
  const framesBeforeInsert = observedChangeFrames;
  const tx = check(await owner.from('transactions').insert({
    description: 'Movimentação fictícia', value_cents: 2000, type: 'saida',
    category: 'Teste', date: new Date().toISOString().slice(0, 10), account_id: bank.id,
  }).select('id').single(), 'Inserir movimentação no Postgres real');
  try {
    await expect(receipt).toHaveCount(0, { timeout: 15000 });
  } catch (error) {
    console.error(`Realtime status após lançamento: inscrição Postgres confirmada=${postgresSubscribed}; quadros de alteração recebidos após o lançamento=${observedChangeFrames - framesBeforeInsert}.`);
    throw error;
  }
  console.log('PASS: lançamento real no Supabase local invalida a confirmação via Realtime.');

  await confirm();
  check(await owner.from('accounts').update({ balance_cents: 125000 }).eq('id', bank.id), 'Alterar conta');
  await expect(receipt).toHaveCount(0, { timeout: 15000 });
  console.log('PASS: atualização de conta invalida a confirmação.');

  await confirm();
  check(await owner.from('transactions').update({ deleted_at: new Date().toISOString() }).eq('id', tx.id), 'Excluir movimentação logicamente');
  await expect(receipt).toHaveCount(0, { timeout: 15000 });
  console.log('PASS: exclusão lógica de movimentação também invalida a confirmação.');

  await confirm();
  const accountsRequest = url => url.pathname === '/rest/v1/accounts';
  await page.route(accountsRequest, async route => {
    const response = await route.fetch();
    assert(response.ok());
    const complete = await response.json();
    assert(complete.length === 3);
    await route.fulfill({
      response, json: complete.slice(0, 1), headers: { ...response.headers(), 'content-range': '0-0/3' },
    });
  }, { times: 1 });
  // Espere a resposta realmente truncada, não apenas o estado de carregamento.
  const truncated = page.waitForResponse(response =>
    accountsRequest(new URL(response.url())) && response.headers()['content-range'] === '0-0/3');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const injected = await truncated;
  assert.equal(await injected.finished(), null);
  await expect(panel.getByRole('status')).toHaveText('Saldo não confirmado. Aguardando lista completa de contas.');
  await expect(receipt).toHaveCount(0);
  await expect(open).toHaveCount(0);
  await expect(totals.getByText('—', { exact: true })).toHaveCount(3);
  await expect(page.getByText('Cobertura parcial dos saldos. Totais não exibidos.')).toBeVisible();
  console.log('PASS: resumo em Contas oculta patrimônio, ativos e passivos quando a lista é truncada.');
  console.log('PASS: com resposta truncada injetada, a tela não mostra total nem permite confirmar.');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await open.waitFor();

  await confirm();
  await page.context().setOffline(true);
  await expect(receipt).toHaveCount(0);
  await page.context().setOffline(false);
  console.log('PASS: perda de conexão descarta a confirmação.');
} finally {
  await browser.close();
  await admin.auth.admin.deleteUser(user.id);
}
