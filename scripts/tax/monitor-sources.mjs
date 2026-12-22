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
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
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

async function fetchText(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'quantum-finance-tax-monitor' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = pageText(await res.text());
  if (!text) throw new Error('página sem texto');
  return text;
}

async function collect(sources, previous, read = fetchText) {
  const current = { ...previous };
  const failures = [];
  for (const s of sources) {
    try {
      current[s.id] = sha256(await read(s.url));
    } catch {
      // Preserve o último hash válido. Nunca use uma falha como nova referência.
      failures.push(s.id);
    }
  }
  return { current, failures, changed: compare(previous, current) };
}

async function selfTest() {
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
  assert.equal((await collect(sources, {}, fail)).failures.length, 3);
  const recovered = await collect(sources, partial.current, () => 'novo');
  assert.deepEqual(recovered.changed, ['A']);
  assert.deepEqual(recovered.failures, []);
  console.log('self-test ok');
}

async function main() {
  if (process.argv[2] === '--self-test') return selfTest();
  const [statePath, reportPath] = process.argv.slice(2);
  if (!statePath || !reportPath) throw new Error('uso: monitor-sources.mjs <estado.json> <relatorio.md>');
  const { sources } = JSON.parse(readFileSync(new URL('../../docs/tax/monitored-sources.json', import.meta.url), 'utf8'));
  const previous = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
  const { current, failures, changed } = await collect(sources, previous);
  writeFileSync(statePath, JSON.stringify(current, null, 2));
  const byId = Object.fromEntries(sources.map(s => [s.id, s]));
  const lines = [];
  if (changed.length) {
    lines.push('O texto destas fontes oficiais mudou desde a última verificação:', '');
    for (const id of changed) lines.push(`- [${byId[id].label}](${byId[id].url}) (\`${id}\`)`);
    lines.push('', 'Revise o que mudou e, se a regra do IRPF foi alterada, atualize `docs/tax/RULE-REGISTRY.md`, `docs/tax/TEST-VECTORS.md` e `src/features/ir/tax/rules2026.ts` em um PR com fonte e vetor. O monitor não altera regras sozinho; mudança de layout da página também dispara este aviso.');
  }
  writeFileSync(reportPath, lines.join('\n'));
  console.log(`fontes: ${sources.length} · mudaram: ${changed.length} · falhas: ${failures.length}`);
  for (const id of failures) console.error(`::error::IRPF — coleta incompleta em ${id}`);
  if (failures.length) process.exitCode = 1;
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
