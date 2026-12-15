import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { stableTotp } from './totp.mjs';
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
requireData('Confirmar TOTP', await owner.app.auth.mfa.challengeAndVerify({
  factorId: factor.id, code: await stableTotp(factor.totp.secret),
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

const [firstAttempt, retry] = await Promise.all([
  owner.app.rpc('create_transfer', transfer),
  owner.app.rpc('create_transfer', transfer),
]);
const transactionId = requireData('Criar transferência com AAL2', firstAttempt);
assert.match(transactionId, /^[0-9a-f-]{36}$/i);
assert.equal(requireData('Criar transferência com a mesma chave em paralelo', retry), transactionId);
const movements = requireData('Consultar o lançamento da transferência',
  await owner.app.from('transactions').select('id').eq('idempotency_key', transfer.p_idempotency_key));
assert.deepEqual(movements, [{ id: transactionId }]);

const before = requireData('Consultar saldo na véspera', await owner.app.rpc('cash_position', { p_today: '2026-02-10' }));
assert.equal(before.find((row) => row.account_id === from)?.balance_cents, 10000);
assert.equal(before.find((row) => row.account_id === to)?.balance_cents, 0);
const rows = requireData('Consultar saldo do titular', await owner.app.rpc('cash_position', { p_today: '2026-02-11' }));
assert.equal(rows.find((row) => row.account_id === from)?.balance_cents, 9750);
assert.equal(rows.find((row) => row.account_id === to)?.balance_cents, 250);

const outsiderDenied = await outsider.app.rpc('cash_position', { p_today: '2026-02-11' });
assert.equal(outsiderDenied.error?.code, '42501', 'Conta sem enrollment não pode contornar o MFA pela API');
assert.ok(outsiderDenied.error?.details === 'mfa_required' ||
  outsiderDenied.error?.message === 'verificação em duas etapas necessária', 'Motivo de MFA ausente para conta sem fator');
const outsiderFactor = requireData('Inscrever segundo titular', await outsider.app.auth.mfa.enroll({ factorType: 'totp' }));
requireData('Verificar segundo titular', await outsider.app.auth.mfa.challengeAndVerify({
  factorId: outsiderFactor.id, code: await stableTotp(outsiderFactor.totp.secret),
}));
const otherRows = requireData('Consultar saldo do segundo titular com AAL2', await outsider.app.rpc('cash_position', { p_today: '2026-02-11' }));
assert.deepEqual(otherRows.filter((row) => row.account_id !== null), []);
console.log('Auth TOTP, autorização de transferência e isolamento de saldo aprovados.');

// QPI-02: exercita a API PostgREST real, com as mesmas permissões do app.
const productAlias = {
  request_id: randomUUID(), scope: 'description', source_description: 'ARROZ ABREV FICTICIO',
  description_key: 'arroz abrev ficticio', issuer_cnpj: null, fiscal_code: null,
  event_type: 'confirm', family: 'Arroz', category: 'Mercearia',
};
const blockedAlias = await aal1.from('shopping_product_alias_events').insert(productAlias);
assert.equal(blockedAlias.error?.code, '42501', 'AAL1 não pode gravar memória');
requireData('Confirmar família pela API AAL2', await owner.app.from('shopping_product_alias_events').insert(productAlias));
const savedAlias = requireData('Ler memória atual pela API', await owner.app.from('shopping_product_aliases_current')
  .select('family,category,description_key').eq('description_key', productAlias.description_key));
assert.deepEqual(savedAlias, [{ family: 'Arroz', category: 'Mercearia', description_key: 'arroz abrev ficticio' }]);
const otherAliases = requireData('Ler memória alheia pela API', await outsider.app.from('shopping_product_aliases_current')
  .select('id').eq('description_key', productAlias.description_key));
assert.deepEqual(otherAliases, [], 'Outro usuário não pode acessar a memória do titular');
const replayAlias = await owner.app.from('shopping_product_alias_events').insert(productAlias);
assert.equal(replayAlias.error?.code, '23505', 'Request repetido deve ser recusado sem duplicação');
requireData('Reverter família pela API', await owner.app.from('shopping_product_alias_events').insert({
  ...productAlias, request_id: randomUUID(), event_type: 'revert', family: null, category: null,
}));
const revertedAliases = requireData('Verificar reversão na view', await owner.app.from('shopping_product_aliases_current')
  .select('id').eq('description_key', productAlias.description_key));
assert.deepEqual(revertedAliases, []);
const aliasHistory = requireData('Verificar eventos preservados', await owner.app.from('shopping_product_alias_events')
  .select('event_type').eq('description_key', productAlias.description_key).order('created_at'));
assert.deepEqual(aliasHistory, [{ event_type: 'confirm' }, { event_type: 'revert' }]);
console.log('QPI-02: API real local, MFA, isolamento, idempotência e reversão aprovados.');

const receiptHeader = {
  chave_acesso: '52260711222333000181650010000001231123456780', emitente: 'LOJA FICTICIA',
  emitente_cnpj: '11222333000181', emitido_em: '2026-07-04', source: 'html',
  total_cents: 4500, soma_itens_cents: 5000, valor_bruto_cents: 5000, desconto_cents: 500,
  aproximado_cents: null, ibs_cents: null, cbs_cents: null,
};
const receiptItems = [
  { description: 'ARROZ FICTICIO C', code: '001', ean: null, unit: 'UN', quantity: '1', unit_price: '30,00', total_cents: 3000, discount_cents: null },
  { description: 'ARROZ FICTICIO D', code: '002', ean: null, unit: 'UN', quantity: '1', unit_price: '20,00', total_cents: 2000, discount_cents: null },
];
const receiptSelection = [{ line_no: 1, quantity: '1', unit: 'un', price_cents: 3000 }];
const receiptArgs = { p_header: receiptHeader, p_items: receiptItems, p_selected: receiptSelection };
const deniedReceipt = await aal1.rpc('record_nfce_receipt', receiptArgs);
assert.equal(deniedReceipt.error?.code, '42501', 'AAL1 não pode importar nota');
const concurrentReceipts = await Promise.all([owner.app.rpc('record_nfce_receipt', receiptArgs), owner.app.rpc('record_nfce_receipt', receiptArgs)]);
const receiptResults = concurrentReceipts.map(result => requireData('Registrar nota concorrente', result));
assert.equal(receiptResults.reduce((sum, row) => sum + row.added, 0), 1);
assert.equal(receiptResults.reduce((sum, row) => sum + row.skipped, 0), 1);
const extension = requireData('Completar seleção fiscal', await owner.app.rpc('record_nfce_receipt', {
  ...receiptArgs, p_selected: [...receiptSelection, { line_no: 2, quantity: '1', unit: 'un', price_cents: 2000 }],
}));
assert.deepEqual(extension, { status: 'imported', added: 1, skipped: 1 });
const receipts = requireData('Consultar ledger fiscal', await owner.app.from('nfce_receipt_ledger').select('total_cents,quantidade_itens'));
assert.deepEqual(receipts, [{ total_cents: 4500, quantidade_itens: 2 }]);
const receiptPrices = requireData('Consultar preços atômicos', await owner.app.from('price_observations').select('id'));
assert.equal(receiptPrices.length, 2);
const otherReceipts = requireData('Isolamento das notas', await outsider.app.from('nfce_receipt_ledger').select('id'));
assert.deepEqual(otherReceipts, []);
console.log('QPI-03: RPC fiscal local real, concorrência, deduplicação, complemento e MFA aprovados.');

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
