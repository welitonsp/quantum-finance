import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const status = JSON.parse(readFileSync(process.env.QF_SUPABASE_STATUS_FILE, 'utf8'));
assert.equal(status.runtime, 'native');
const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = status.env;
assert.match(API_URL, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
assert.ok(ANON_KEY && SERVICE_ROLE_KEY, 'Chaves locais ausentes');
const client = (key = ANON_KEY) => createClient(API_URL, key, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

function requireData(label, { data, error }) {
  assert.equal(error, null, label + ': ' + (error?.code ?? error?.name ?? ''));
  return data;
}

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

for (let attempt = 0; attempt < 12; attempt += 1) {
  const healthy = await fetch(API_URL + '/auth/v1/health', {
    headers: { apikey: ANON_KEY },
    signal: AbortSignal.timeout(10_000),
  }).then((res) => res.ok).catch(() => false);
  if (healthy) break;
  assert.ok(attempt < 11, 'Auth local não respondeu');
  await new Promise((resolve) => setTimeout(resolve, 2000));
}

const admin = client(SERVICE_ROLE_KEY);
async function syntheticUser() {
  const email = randomUUID() + '@example.com';
  const password = randomUUID();
  const { user } = requireData('Criar usuário sintético', await admin.auth.admin.createUser({
    email, password, email_confirm: true,
  }));
  const app = client();
  requireData('Login sintético', await app.auth.signInWithPassword({ email, password }));
  return { app, user, email, password };
}

const owner = await syntheticUser();
const outsider = await syntheticUser();
const [from, to] = [randomUUID(), randomUUID()];
requireData('Preparar contas sintéticas', await admin.from('accounts').insert([
  { id: from, user_id: owner.user.id, name: 'Origem MFA', type: 'corrente', balance_cents: 10000, opening_date: '2026-01-01' },
  { id: to, user_id: owner.user.id, name: 'Destino MFA', type: 'poupanca', balance_cents: 0, opening_date: '2026-01-01' },
]));

const factor = requireData('Inscrever TOTP', await owner.app.auth.mfa.enroll({ factorType: 'totp' }));
const remaining = 30_000 - Date.now() % 30_000;
if (remaining < 5000) await new Promise((resolve) => setTimeout(resolve, remaining + 250));
requireData('Confirmar TOTP', await owner.app.auth.mfa.challengeAndVerify({
  factorId: factor.id, code: totp(factor.totp.secret),
}));
assert.equal(requireData('Consultar AAL2', await owner.app.auth.mfa.getAuthenticatorAssuranceLevel()).currentLevel, 'aal2');

const aal1 = client();
requireData('Abrir nova sessão do titular', await aal1.auth.signInWithPassword({
  email: owner.email, password: owner.password,
}));
const assurance = requireData('Consultar AAL1', await aal1.auth.mfa.getAuthenticatorAssuranceLevel());
assert.equal(assurance.currentLevel, 'aal1');
assert.equal(assurance.nextLevel, 'aal2');

const transfer = {
  p_from_account_id: from, p_to_account_id: to, p_value_cents: 250,
  p_date: '2026-02-11', p_description: 'Teste MFA', p_idempotency_key: randomUUID(),
};
const denied = await aal1.rpc('create_transfer', transfer);
assert.equal(denied.error?.code, '42501', 'A sessão AAL1 deve receber recusa');
assert.ok(denied.error?.details === 'mfa_required' ||
  denied.error?.message === 'verificação em duas etapas necessária', 'Motivo de MFA ausente');

const transactionId = requireData('Criar transferência com AAL2', await owner.app.rpc('create_transfer', transfer));
assert.match(transactionId, /^[0-9a-f-]{36}$/i);
const rows = requireData('Consultar saldo do titular', await owner.app.rpc('cash_position', { p_today: '2026-02-11' }));
assert.equal(rows.find((row) => row.account_id === from)?.balance_cents, 9750);
assert.equal(rows.find((row) => row.account_id === to)?.balance_cents, 250);

const outsiderDenied = await outsider.app.rpc('cash_position', { p_today: '2026-02-11' });
assert.equal(outsiderDenied.error?.code, '42501', 'Conta sem enrollment não pode contornar o MFA pela API');
assert.ok(outsiderDenied.error?.details === 'mfa_required' ||
  outsiderDenied.error?.message === 'verificação em duas etapas necessária', 'Motivo de MFA ausente para conta sem fator');
console.log('Auth TOTP, autorização de transferência e isolamento de saldo aprovados.');

async function assertEdgeRejection(app, reason) {
  const { session } = requireData('Ler sessão para a Edge Function', await app.auth.getSession());
  assert.ok(session?.access_token, 'Sessão de teste ausente');
  const response = await fetch(API_URL + '/functions/v1/quantum-ai', {
    method: 'POST',
    headers: {
      apikey: ANON_KEY,
      Authorization: 'Bearer ' + session.access_token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ op: 'chat', prompt: 'Teste sintético do gate de autorização.' }),
    signal: AbortSignal.timeout(120_000),
  });
  assert.equal(response.status, 403, 'A Edge Function deve recusar antes de consultar o provedor de IA');
  const data = await response.json();
  assert.equal(data.error?.code, 'permission-denied');
  assert.equal(data.error?.reason, reason);
  assert.deepEqual(Object.keys(data.error).sort(), ['code', 'message', 'reason']);
}

await assertEdgeRejection(aal1, 'mfa_required');
await assertEdgeRejection(owner.app, 'ai_consent_required');
console.log('Edge Function diferencia recusa de MFA e ausência de consentimento por HTTP.');
