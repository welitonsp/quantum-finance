import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { stableTotp } from './totp.mjs';
import { readFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const status = JSON.parse(readFileSync(process.env.QF_SUPABASE_STATUS_FILE, 'utf8'));
const { API_URL, SERVICE_ROLE_KEY } = status.env;
const appUrl = new URL(process.env.QF_APP_URL);
assert.match(API_URL, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
assert.ok(['127.0.0.1', 'localhost'].includes(appUrl.hostname), 'Frontend precisa ser local');

const admin = createClient(API_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const email = `${randomUUID()}@example.com`;
const password = `Qf-${randomUUID()}`;
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(created.error, null, 'Não foi possível criar o usuário sintético');
// Trava de acesso (migration 20261217140000): libera a conta de teste.
const allowed = await admin.from('app_allowed_users').insert({ user_id: created.data.user.id });
assert.equal(allowed.error, null, 'Não foi possível liberar o usuário sintético');

const browser = await chromium.launch();
const page = await browser.newPage();

try {
  await page.goto(appUrl.href);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar com e-mail' }).click();

  await page.getByRole('heading', { name: 'Proteja sua conta para continuar' }).waitFor();
  await page.getByRole('button', { name: 'Configurar app autenticador' }).click();
  const secret = (await page.locator('code').textContent())?.trim();
  assert.ok(secret, 'Chave TOTP não apareceu na inscrição');

  await page.getByLabel('Código do app autenticador').fill('123');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.getByText('Digite o código de 6 dígitos do seu app autenticador.').waitFor();

  await page.getByLabel('Código do app autenticador').fill(await stableTotp(secret));
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.getByRole('heading', { name: 'Proteja sua conta para continuar' }).waitFor({ state: 'detached' });

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar com e-mail' }).click();

  await page.getByRole('heading', { name: 'Verificação em duas etapas' }).waitFor();
  const currentCode = await stableTotp(secret);
  await page.getByLabel('Código do app autenticador').fill(currentCode === '000000' ? '000001' : '000000');
  await page.getByRole('button', { name: 'Verificar código' }).click();
  await page.getByText('Código inválido ou expirado. Tente novamente.').waitFor();

  await page.getByLabel('Código do app autenticador').fill(await stableTotp(secret));
  await page.getByRole('button', { name: 'Verificar código' }).click();
  await page.getByRole('heading', { name: 'Verificação em duas etapas' }).waitFor({ state: 'detached' });
  console.log('Inscrição obrigatória, feedback visível e novo login TOTP aprovados no navegador.');

  const userId = created.data.user.id;
  const account = await admin.from('accounts').insert({
    user_id: userId, name: 'Conta fictícia para projeção', type: 'corrente',
    balance_cents: 50000, opening_date: '2020-01-01',
  }).select('id').single();
  assert.equal(account.error, null);
  const movement = await admin.from('transactions').insert({
    user_id: userId, account_id: account.data.id, description: 'Despesa fictícia para projeção',
    type: 'saida', category: 'Teste', value_cents: 9000, date: new Date().toLocaleDateString('sv-SE'),
  });
  assert.equal(movement.error, null);

  const cashRequest = url => url.pathname === '/rest/v1/rpc/cash_position';
  const rejectCashRequest = route => route.fulfill({
    status: 503, headers: { 'access-control-allow-origin': '*' },
    json: { code: 'TEST_CASH_UNAVAILABLE', message: 'Falha simulada da consulta local' },
  });
  await page.route(cashRequest, rejectCashRequest);
  const failed = page.waitForResponse(response => cashRequest(new URL(response.url())) && response.status() === 503);
  await page.reload();
  await failed;
  const projections = page.getByRole('tab', { name: 'Projeções', exact: true });
  const overview = page.getByRole('tab', { name: 'Resumo', exact: true });
  const forecast = page.getByRole('region', { name: 'Projeção de Fluxo de Caixa' });
  const spending = page.getByRole('region', { name: 'Posso gastar hoje?' });
  const summary = page.getByRole('region', { name: 'Resumo financeiro' });
  await expect(summary.getByRole('heading', { level: 1 })).toHaveText('—');
  await expect(summary.getByRole('status').filter({ hasText: 'Saldo atual não confirmado.' })).toBeVisible();
  await expect(summary.getByText('Situação:', { exact: true })).toHaveCount(0);
  await expect(spending.getByRole('status')).toContainText('Não foi possível confirmar o saldo atual');
  await expect(spending.getByText(/R\$/)).toHaveCount(0);
  await projections.click();
  await expect(forecast.getByRole('status')).toContainText('Não foi possível confirmar o saldo de referência');
  await expect(forecast.getByText('Saldo em 30 dias', { exact: true })).toHaveCount(0);

  await page.unroute(cashRequest, rejectCashRequest);
  await page.reload();
  await expect(forecast.getByText('Saldo em 30 dias', { exact: true })).toBeVisible();
  await overview.click();
  await expect(spending.getByText('Estimativa disponível', { exact: true })).toBeVisible();
  await expect(summary.getByRole('heading', { level: 1 })).toHaveText(/410,00/);
  console.log('PASS: resumo de Hoje não exibe abertura como saldo e volta com R$ 410,00 confirmado.');
  console.log('PASS: Posso gastar não usa a abertura e volta após recuperar o saldo atual.');
  console.log('PASS: projeção não usa saldo de abertura quando a consulta falha e volta após recuperar o saldo atual.');

  const cardsRequest = url => url.pathname === '/rest/v1/credit_cards';
  const rejectCardsRequest = route => route.fulfill({
    status: 503, headers: { 'access-control-allow-origin': '*' },
    json: { code: 'TEST_CARDS_UNAVAILABLE', message: 'Falha simulada dos cartões no ambiente local' },
  });
  await page.route(cardsRequest, rejectCardsRequest);
  const failedCards = page.waitForResponse(response => cardsRequest(new URL(response.url())) && response.status() === 503);
  await page.reload();
  await failedCards;
  await expect(spending.getByRole('status')).toBeVisible();
  await expect(spending.getByText(/R\$/)).toHaveCount(0);
  // O GET 503 é repetido com backoff pela SDK. Espere o estado terminal
  // sem exigir que apareça enquanto as tentativas ainda estão em curso.
  await expect(spending.getByRole('status')).toContainText('Não foi possível conferir faturas ou despesas fixas', { timeout: 20_000 });
  await expect(spending.getByText(/R\$/)).toHaveCount(0);
  await page.unroute(cardsRequest, rejectCardsRequest);
  await page.reload();
  await expect(spending.getByText('Estimativa disponível', { exact: true })).toBeVisible();
  console.log('PASS: Posso gastar não interpreta falha de cartões como nenhuma fatura; volta com lista vazia confirmada.');

} finally {
  await browser.close();
  if (created.data.user) await admin.auth.admin.deleteUser(created.data.user.id);
}
