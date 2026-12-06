import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const status = JSON.parse(readFileSync(process.env.QF_SUPABASE_STATUS_FILE, 'utf8'));
const { API_URL, SERVICE_ROLE_KEY } = status.env;
const appUrl = new URL(process.env.QF_APP_URL);
assert.match(API_URL, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
assert.ok(['127.0.0.1', 'localhost'].includes(appUrl.hostname), 'Frontend precisa ser local');

function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = Array.from(secret.replace(/=+$/, '').toUpperCase(), (char) => {
    const index = alphabet.indexOf(char);
    assert.ok(index >= 0, 'Secret TOTP inválido');
    return index.toString(2).padStart(5, '0');
  }).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', key).update(counter).digest();
  const offset = hash.at(-1) & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function stableTotp(secret) {
  const remaining = 30_000 - Date.now() % 30_000;
  if (remaining < 5000) await new Promise((resolve) => setTimeout(resolve, remaining + 250));
  return totp(secret);
}

const admin = createClient(API_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const email = `${randomUUID()}@example.com`;
const password = `Qf-${randomUUID()}`;
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(created.error, null, 'Não foi possível criar o usuário sintético');

const browser = await chromium.launch();
const page = await browser.newPage();

try {
  await page.goto(appUrl.href);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar com e-mail' }).click();

  await page.getByRole('heading', { name: 'Proteja sua conta para continuar' }).waitFor();
  await page.getByRole('button', { name: 'Ativar verificação em duas etapas' }).click();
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
} finally {
  await browser.close();
  if (created.data.user) await admin.auth.admin.deleteUser(created.data.user.id);
}
