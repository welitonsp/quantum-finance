#!/usr/bin/env node
/**
 * Monitor das fontes oficiais do IRPF (TX01 lote 6).
 *
 * Baixa cada fonte de docs/tax/monitored-sources.json, reduz a página a texto,
 * calcula o SHA-256 e compara com o estado anterior. Só relata: nunca altera
 * regra do motor. Uso:
 *   node scripts/tax/monitor-sources.mjs <estado.json> <relatorio.md>
 *   node scripts/tax/monitor-sources.mjs --self-test
 */
import { prepareReadings } from './prepare-readings.mjs';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

export function pageText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

/** Compara estados { id: hash }. Fonte nova não conta como mudança (é a linha de base). */
export function compare(previous, current) {
  const changed = [];
  for (const [id, hash] of Object.entries(current)) {
    if (previous[id] && previous[id] !== hash) changed.push(id);
  }
  return changed;
}

// Nunca registrar mensagens arbitrárias, URLs de redirecionamento ou conteúdo remoto.
function failureReason(error) {
  if (error?.name === 'TimeoutError') return 'timeout';
  if (/^HTTP [1-5][0-9]{2}$/.test(error?.message) || ['página sem texto', 'documento inesperado', 'fonte fora da lista'].includes(error?.message)) return error.message;
  const code = error?.cause?.code;
  if (['EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNREFUSED',
    'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'CERT_HAS_EXPIRED',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(code)) return code;
  return 'falha não identificada';
}

// HTTP 200 também pode trazer uma tela de erro. Validar sem alterar o texto usado no hash.
function matchesDocument(id, text) {
  const normalized = text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase();
  // A lista de tabelas muda quando a Receita publica a de um ano novo.
  if (id === 'RFBTABELAS') return /\bTRIBUTACAO DE 2026\b/.test(normalized) && /\bTRIBUTACAO DE 2025\b/.test(normalized);
  const table = id.match(/^RFB(\d{4})$/);
  if (table) {
    return new RegExp(`\\bTRIBUTACAO DE ${table[1]}\\b`).test(normalized) &&
      /\bBASE DE CALCULO\b.{0,80}\bALIQUOTA\b/.test(normalized);
  }
  // Usar a primeira lei do cabeçalho, não as referências a outras leis no corpo.
  const heading = normalized.match(/\bLEI N[^0-9]{0,12}(\d{1,2})\s*\.?\s*(\d{3})\b/);
  return !!heading && id === 'L' + heading[1] + heading[2] && /\bART\.?\s*1(?!\d)/.test(normalized);
}

// O Planalto derruba a conexão (ECONNRESET) de clientes sem cara de navegador vindos de
// servidores de fora; os mesmos cabeçalhos de um navegador comum passam.
const REQUEST_HEADERS = Object.freeze({
  'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 quantum-finance-tax-monitor',
  accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
  'accept-language': 'pt-BR,pt;q=0.9',
});

// Só os sites oficiais. Um catálogo alterado não pode levar o monitor a outro endereço.
const OFFICIAL_HOSTS = new Set(['www.planalto.gov.br', 'www.gov.br']);

export function officialUrl(url) {
  let target;
  try {
    target = new URL(url);
  } catch {
    throw new Error('fonte fora da lista');
  }
  if (target.protocol !== 'https:' || !OFFICIAL_HOSTS.has(target.hostname) || target.username || target.password || target.port) {
    throw new Error('fonte fora da lista');
  }
  return `https://${target.hostname}${target.pathname}${target.search}`;
}

async function fetchOnce(url, id) {
  const res = await fetch(officialUrl(url), { signal: AbortSignal.timeout(30_000), headers: REQUEST_HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = pageText(await res.text());
  if (!text) throw new Error('página sem texto');
  if (!matchesDocument(id, text)) throw new Error('documento inesperado');
  return text;
}

const TRANSIENT = ['HTTP 502', 'HTTP 503', 'HTTP 504', 'timeout', 'EAI_AGAIN',
  'ECONNRESET', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'];
// Espera crescente entre as tentativas: 2 s e depois 8 s.
const RETRY_WAITS_MS = [2_000, 8_000];

async function fetchText(url, read, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await read(url);
    } catch (error) {
      if (!TRANSIENT.includes(failureReason(error)) || attempt >= RETRY_WAITS_MS.length) throw error;
      await wait(RETRY_WAITS_MS[attempt]);
    }
  }
}

function readSource(url, id) {
  return fetchText(url, target => fetchOnce(target, id));
}

async function collect(sources, previous, read = readSource) {
  const current = { ...previous };
  const failures = [];
  const reasons = new Map();
  for (const s of sources) {
    try {
      current[s.id] = sha256(await read(s.url, s.id));
    } catch (error) {
      reasons.set(s.id, failureReason(error));
      // Preserve o último hash válido. Nunca use uma falha como nova referência.
      failures.push(s.id);
    }
  }
  return { current, failures, reasons, changed: compare(previous, current) };
}

// Um hash em cache pode ter sido preservado após falha. Só conte leituras desta execução.
function coverage(sources, previous, failures) {
  const read = sources.filter(({ id }) => !failures.includes(id));
  const compared = read.filter(({ id }) => previous[id]).length;
  return { collected: read.length, compared, initial: read.length - compared };
}

// O cache antigo guarda apenas hashes. Uma falha nunca renova a data.
function lastReads(sources, previous, failures, priorDates, now) {
  return Object.fromEntries(sources.flatMap(({ id }) => {
    if (!failures.includes(id)) return [[id, now]];
    const prior = priorDates?.[id];
    if (!previous[id] || typeof prior !== 'string' || !Number.isFinite(Date.parse(prior))
      || new Date(prior).toISOString() !== prior) return [];
    return [[id, prior]];
  }));
}

async function selfTest() {
  // Conferir também o arquivo que será empacotado no app, inclusive em PRs de dados.
  const dir = new URL('../../docs/tax/', import.meta.url);
  const catalog = JSON.parse(readFileSync(new URL('monitored-sources.json', dir), 'utf8'));
  const snapshot = JSON.parse(readFileSync(new URL('source-readings.json', dir), 'utf8'));
  assert.ok(Array.isArray(snapshot));
  if (snapshot.length) {
    assert.deepEqual(prepareReadings('IRPF_SOURCE_READINGS=' + JSON.stringify(snapshot),
      catalog.sources, [], Date.now()), snapshot);
  }
  assert.equal(pageText('<p>Art.&nbsp;1º</p><script>x()</script>  <b>texto</b>'), 'Art. 1º texto');
  assert.equal(pageText('<div>a</div>\n\n<div>b</div>'), pageText('<span>a</span> <span>b</span>'));
  assert.deepEqual(compare({ A: '1', B: '2' }, { A: '1', B: '3', C: '9' }), ['B']);
  assert.deepEqual(compare({}, { A: '1' }), []);
  const sources = ['A', 'B', 'C'].map(id => ({ id, url: id }));
  const fail = () => { throw new Error('HTTP 503'); };
  const partial = await collect(sources, { A: '1', B: '2' }, url => url === 'B' ? 'novo' : fail());
  assert.deepEqual(partial.current, { A: '1', B: sha256('novo') });
  assert.deepEqual(partial.changed, ['B']);
  assert.deepEqual(partial.failures, ['A', 'C']);
  assert.deepEqual(coverage(sources, { A: '1', B: '2' }, partial.failures), { collected: 1, compared: 1, initial: 0 });
  const before = '2026-12-14T11:00:00.000Z';
  const now = '2026-12-21T11:00:00.000Z';
  const prior = { A: before, B: before, C: before };
  assert.deepEqual(lastReads(sources, { A: '1', B: '2' }, partial.failures, prior, now), { A: before, B: now });
  assert.deepEqual(lastReads(sources, { A: '1' }, partial.failures, undefined, now), { B: now });
  assert.deepEqual(lastReads(sources, { A: '1' }, partial.failures, { A: 'inválida' }, now), { B: now });
  const registry = [{ id: 'A', url: 'https://example.org/a' }, { id: 'B', url: 'https://example.org/b' }];
  const rows = registry.map((s, i) => ({ ...s, checkedAt: now, failed: i === 1, lastSuccess: i === 1 ? before : now }));
  const log = data => '2026-12-21T11:00:01.000Z IRPF_SOURCE_READINGS=' + JSON.stringify(data);
  const prepare = (data, priorRows = []) => prepareReadings(log(data), registry, priorRows, Date.parse(now));
  assert.deepEqual(prepare(rows), rows);
  assert.throws(() => prepare(rows, rows));
  assert.throws(() => prepare([rows[0], rows[0]]));
  assert.throws(() => prepare(rows.slice(1)));
  for (const change of [{ url: 'other' }, { failed: 'false' }, { checkedAt: before },
    { lastSuccess: now }, { lastSuccess: 'invalid' }, { unexpected: true }]) {
    assert.throws(() => prepare([rows[0], { ...rows[1], ...change }]));
  }
  assert.throws(() => prepareReadings(log(rows) + '\n' + log(rows), registry, [], Date.parse(now)));
  const unavailable = await collect(sources, {}, fail);
  assert.equal(unavailable.failures.length, 3);
  assert.deepEqual(coverage(sources, {}, unavailable.failures), { collected: 0, compared: 0, initial: 0 });
  const recovered = await collect(sources, partial.current, () => 'novo');
  assert.deepEqual(recovered.changed, ['A']);
  assert.deepEqual(recovered.failures, []);
  assert.deepEqual(coverage(sources, partial.current, recovered.failures), { collected: 3, compared: 2, initial: 1 });
  assert.equal(partial.reasons.get('A'), 'HTTP 503');
  assert.equal(failureReason(new Error('conteúdo externo')), 'falha não identificada');
  let attempts = 0;
  const retry = () => ++attempts === 1 ? fail() : 'ok';
  assert.equal(await fetchText('A', retry, () => {}), 'ok');
  assert.equal(attempts, 2);
  attempts = 0;
  const waits = [];
  await assert.rejects(fetchText('A', () => { attempts += 1; return fail(); }, ms => { waits.push(ms); }), /HTTP 503/);
  assert.equal(attempts, 3);
  assert.deepEqual(waits, [2_000, 8_000]);
  assert.match(REQUEST_HEADERS['user-agent'], /^Mozilla\/5\.0 /);
  for (const s of catalog.sources) assert.equal(officialUrl(s.url), s.url, s.id);
  for (const bad of ['http://www.gov.br/x', 'https://exemplo.com/x', 'https://www.gov.br.exemplo.com/x',
    'https://user@www.gov.br/x', 'https://www.gov.br:8443/x', 'não é endereço']) {
    assert.throws(() => officialUrl(bad), /fonte fora da lista/, bad);
  }
  assert.equal(failureReason(new Error('fonte fora da lista')), 'fonte fora da lista');
  await assert.rejects(fetchText('A', () => { throw new Error('HTTP 403'); }, () => assert.fail()), /HTTP 403/);
  const law = pageText('<b>Lei nº 15.270</b> Art. 1º Altera a Lei nº 9.250.');
  assert.equal(matchesDocument('L15270', law), true);
  assert.equal(matchesDocument('L9250', law), false);
  assert.equal(matchesDocument('L15270', 'Lei nº 15.270 Art. 10'), false);
  assert.equal(matchesDocument('RFB2026', 'Tributação de 2026 Base de cálculo Alíquota'), true);
  assert.equal(matchesDocument('RFB2026', 'Tributação de 2025 Base de cálculo Alíquota'), false);
  assert.equal(matchesDocument('RFB2025', 'Tributação de 2025 Base de cálculo Alíquota'), true);
  assert.equal(matchesDocument('RFBTABELAS', 'Tabelas Tributação de 2026 Tributação de 2025'), true);
  assert.equal(matchesDocument('RFBTABELAS', 'Serviço indisponível'), false);
  assert.equal(matchesDocument('RFB2026', 'Serviço indisponível'), false);
  console.log('self-test ok');
}

async function main() {
  if (process.argv[2] === '--self-test') return selfTest();
  const [statePath, reportPath] = process.argv.slice(2);
  if (!statePath || !reportPath) throw new Error('uso: monitor-sources.mjs <estado.json> <relatorio.md>');
  const { sources } = JSON.parse(readFileSync(new URL('../../docs/tax/monitored-sources.json', import.meta.url), 'utf8'));
  let state = {};
  try {
    state = JSON.parse(readFileSync(statePath, 'utf8'));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const { _lastReadUtc, ...previous } = state;
  const { current, failures, reasons, changed } = await collect(sources, previous);
  const checkedAt = new Date().toISOString();
  const dates = lastReads(sources, previous, failures, _lastReadUtc, checkedAt);
  // Preparar o log com scripts/tax/prepare-readings.mjs antes do PR de publicação.
  const readings = sources.map(({ id, url }) => ({
    id, url, checkedAt, failed: failures.includes(id), lastSuccess: dates[id] ?? null,
  }));
  console.log('IRPF_SOURCE_READINGS=' + JSON.stringify(readings));
  writeFileSync(statePath, JSON.stringify({ ...current, _lastReadUtc: dates }, null, 2));
  const byId = Object.fromEntries(sources.map(s => [s.id, s]));
  const lines = [];
  if (changed.length) {
    lines.push('O texto destas fontes oficiais mudou desde a última verificação:', '');
    for (const id of changed) lines.push(`- [${byId[id].label}](${byId[id].url}) (\`${id}\`)`);
    lines.push('', 'Revise o que mudou e, se a regra do IRPF foi alterada, atualize `docs/tax/RULE-REGISTRY.md`, `docs/tax/TEST-VECTORS.md` e o arquivo do ano em `src/features/ir/tax/` em um PR com fonte e vetor. O monitor não altera regras sozinho; mudança de layout da página também dispara este aviso.');
  }
  writeFileSync(reportPath, lines.join('\n'));
  console.log(`fontes: ${sources.length} · mudaram: ${changed.length} · falhas: ${failures.length}`);
  const { collected, compared, initial } = coverage(sources, previous, failures);
  const summary = [
    '### IRPF — cobertura da coleta',
    '',
    `- Fontes lidas nesta execução — ${collected}/${sources.length}`,
    `- Comparadas com leitura anterior — ${compared}/${sources.length}`,
    `- Primeiras leituras — ${initial}`,
    `- Falhas — ${failures.length}`,
    compared ? `- Mudanças de texto — ${changed.length}/${compared} comparações` : '- Mudanças de texto — sem comparação disponível',
    '',
    'Última coleta bem-sucedida registrada (UTC). A leitura não indica aprovação fiscal.',
    '',
    '| Fonte | Nesta execução | Último sucesso |',
    '| --- | --- | --- |',
    ...sources.map(({ id, label }) => `| ${label} | ${failures.includes(id) ? 'Falha' : 'Lida'} | ${dates[id] ?? 'Sem data registrada'} |`),
  ].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n\n');
  for (const id of failures) console.error(`::error::IRPF — coleta incompleta em ${id} (${reasons.get(id)})`);
  if (failures.length) process.exitCode = 1;
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
