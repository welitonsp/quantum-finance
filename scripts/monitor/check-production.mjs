// Confere se o app publicado está de pé, sem login e sem ler dados de ninguém.
// Uso: node scripts/monitor/check-production.mjs <relatorio.md>
//      node scripts/monitor/check-production.mjs --self-test
// Sai com 0 quando tudo responde. Com falha, grava o relatório e sai com 1.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const APP_URL = 'https://quantum-finance-pi.vercel.app';
const OTHER_SITE = 'https://site-estranho.example';
const ATTEMPTS = 3;
const TIMEOUT_MS = 20_000;

/** Lê os identificadores públicos do Supabase que já vão no pacote do app. */
export function readPublicEnv(text) {
  const value = name => text.match(new RegExp(`^${name}=(.+)$`, 'm'))?.[1]?.trim();
  const url = value('VITE_SUPABASE_URL');
  const key = value('VITE_SUPABASE_ANON_KEY');
  if (!url || !key) throw new Error('.env.production sem os identificadores do Supabase');
  return { url, key };
}

/** Cada verificação devolve null (tudo certo) ou o motivo da falha, em texto simples. */
export function buildChecks({ url, key }, request) {
  const headers = { apikey: key };
  return [
    ['Página do app', async () => {
      const page = await request(`${APP_URL}/`);
      if (page.status !== 200) return `a página respondeu ${page.status}`;
      const html = await page.text();
      const script = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/)?.[1];
      if (!script) return 'a página abriu sem o programa principal';
      const code = await request(new URL(script, `${APP_URL}/`).href);
      const type = code.headers.get('content-type') ?? '';
      if (code.status !== 200 || !type.includes('javascript')) return `o programa principal respondeu ${code.status} (${type || 'sem tipo'})`;
      return null;
    }],
    ['Login', async () => {
      const res = await request(`${url}/auth/v1/health`, { headers });
      return res.status === 200 ? null : `o serviço de login respondeu ${res.status}`;
    }],
    ['Banco de dados', async () => {
      // Sem login o banco nega a leitura (42501). Essa recusa prova que ele está de pé.
      const res = await request(`${url}/rest/v1/accounts?select=id&limit=1`, { headers });
      const body = await res.text();
      return res.status === 200 || body.includes('42501') ? null : `o banco respondeu ${res.status}`;
    }],
    ['Função da IA', async () => {
      // OPTIONS inicia a função sem login e sem gastar cota do provedor de IA.
      const ask = origin => request(`${url}/functions/v1/quantum-ai`, {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'POST' },
      });
      const app = await ask(APP_URL);
      if (!app.ok) return `a função respondeu ${app.status}`;
      // Só o endereço do app pode usar a IA pelo navegador (supabase/functions/quantum-ai/cors.ts).
      if (app.headers.get('access-control-allow-origin') !== APP_URL) return 'a função não libera o endereço do app';
      const other = await ask(OTHER_SITE);
      return other.headers.has('access-control-allow-origin') ? 'a função aceita chamadas de outros sites' : null;
    }],
  ];
}

export async function runChecks(checks, { attempts = ATTEMPTS, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const failures = [];
  for (const [name, check] of checks) {
    let reason = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try { reason = await check(); } catch (error) { reason = `sem resposta (${error?.name ?? 'erro'})`; }
      if (reason === null) break;
      if (attempt < attempts) await wait(attempt * 15_000);
    }
    console.log(`${reason === null ? 'OK  ' : 'FALHA'} ${name}${reason === null ? '' : `: ${reason}`}`);
    if (reason !== null) failures.push({ name, reason });
  }
  return failures;
}

export function report(failures, when) {
  return [
    `A verificação automática de ${when} encontrou ${failures.length === 1 ? 'uma falha' : `${failures.length} falhas`} no app publicado, depois de ${ATTEMPTS} tentativas:`,
    '',
    ...failures.map(f => `- **${f.name}**: ${f.reason}`),
    '',
    `App: ${APP_URL}`,
    '',
    'Este aviso é fechado sozinho quando tudo voltar a responder.',
  ].join('\n');
}

async function selfTest() {
  const env = readPublicEnv('# x\nVITE_SUPABASE_URL=https://banco.test\nVITE_SUPABASE_ANON_KEY=publica\n');
  assert.deepEqual(env, { url: 'https://banco.test', key: 'publica' });
  assert.throws(() => readPublicEnv(''));
  readPublicEnv(readFileSync('.env.production', 'utf8'));

  const js = { 'content-type': 'application/javascript' };
  const allow = value => new Response(null, { status: 204, headers: value ? { 'access-control-allow-origin': value } : {} });
  const healthy = {
    [`${APP_URL}/`]: () => new Response('<script type="module" crossorigin src="/assets/index-a.js"></script>'),
    [`${APP_URL}/assets/index-a.js`]: () => new Response('1', { headers: js }),
    'https://banco.test/auth/v1/health': () => new Response('{}'),
    'https://banco.test/rest/v1/accounts?select=id&limit=1': () => new Response('{"code":"42501"}', { status: 401 }),
    'https://banco.test/functions/v1/quantum-ai': init => allow(init.headers.origin === APP_URL ? APP_URL : null),
  };
  const run = async (over = {}) => runChecks(
    buildChecks(env, async (href, init) => ({ ...healthy, ...over })[href](init)), { attempts: 2, wait: async () => {} });
  assert.deepEqual(await run(), []);
  const names = async over => (await run(over)).map(f => f.name);
  // Página que devolve HTML no lugar do programa: tela branca para quem abre.
  assert.deepEqual(await names({ [`${APP_URL}/assets/index-a.js`]: () => new Response('<html>', { headers: { 'content-type': 'text/html' } }) }), ['Página do app']);
  assert.deepEqual(await names({ 'https://banco.test/auth/v1/health': () => { throw new TypeError('rede'); } }), ['Login']);
  // Chave recusada também é 401, mas não é o banco respondendo.
  assert.deepEqual(await names({ 'https://banco.test/rest/v1/accounts?select=id&limit=1': () => new Response('Invalid API key', { status: 401 }) }), ['Banco de dados']);
  assert.deepEqual(await names({ 'https://banco.test/functions/v1/quantum-ai': () => new Response('', { status: 503 }) }), ['Função da IA']);
  assert.deepEqual(await names({ 'https://banco.test/functions/v1/quantum-ai': () => allow('*') }), ['Função da IA'], 'aberta a qualquer site');
  assert.deepEqual(await names({ 'https://banco.test/functions/v1/quantum-ai': init => allow(init.headers.origin) }), ['Função da IA'], 'devolve qualquer origem');
  assert.deepEqual(await names({ 'https://banco.test/functions/v1/quantum-ai': () => allow(null) }), ['Função da IA'], 'app barrado');
  let calls = 0;
  assert.deepEqual(await names({ 'https://banco.test/auth/v1/health': () => new Response('', { status: ++calls === 1 ? 500 : 200 }) }), [], 'uma falha passageira não avisa');
  assert.match(report([{ name: 'Login', reason: 'x' }], 'hoje'), /uma falha[\s\S]*\*\*Login\*\*: x/);
  console.log('self-test OK');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv[2] === '--self-test') {
    await selfTest();
  } else {
    const request = (href, init = {}) => fetch(href, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const failures = await runChecks(buildChecks(readPublicEnv(readFileSync('.env.production', 'utf8')), request));
    if (failures.length > 0) {
      const when = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
      if (process.argv[2]) writeFileSync(process.argv[2], report(failures, when));
      process.exitCode = 1;
    }
  }
}
