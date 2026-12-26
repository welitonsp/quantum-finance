// Confere se as verificações agendadas continuam rodando. Só leitura.
// Uso: node check-freshness.mjs <relatorio.md>  |  node check-freshness.mjs --self-test
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

export const WATCHED = [
  { file: 'production-monitor.yml', name: 'Monitor do app publicado', maxHours: 12 },
  { file: 'tax-sources-monitor.yml', name: 'Monitor das fontes do Imposto de Renda', maxHours: 8 * 24 },
];

/** Texto do problema, ou null quando está em dia. */
export function staleness({ name, maxHours }, lastRunAt, createdAt, now) {
  // Verificação nova ainda não teve tempo de rodar: conta desde a criação.
  const since = Date.parse(lastRunAt ?? createdAt);
  const hours = Math.floor((now - since) / 3_600_000);
  if (Number.isFinite(hours) && hours <= maxHours) return null;
  return lastRunAt
    ? `${name}: a última execução agendada foi há ${hours} horas (o limite é ${maxHours}).`
    : `${name}: nenhuma execução agendada até agora.`;
}

function selfTest() {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const item = { name: 'Teste', maxHours: 12 };
  const old = '2026-01-01T00:00:00Z';
  assert.equal(staleness(item, '2026-12-25T00:00:00Z', old, now), null);
  assert.match(staleness(item, '2026-12-24T23:00:00Z', old, now), /há 13 horas/);
  assert.match(staleness(item, undefined, old, now), /nenhuma execução/);
  assert.equal(staleness(item, undefined, '2026-12-25T11:00:00Z', now), null);
  assert.ok(staleness(item, 'inválida', old, now));
  console.log('Autoteste aprovado.');
}

async function api(path) {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/${path}`, {
    headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub respondeu ${response.status}`);
  return response.json();
}

async function main(reportPath) {
  const problems = [];
  for (const item of WATCHED) {
    const workflow = await api(item.file);
    if (workflow.state !== 'active') {
      problems.push(`${item.name}: o agendamento está desligado no GitHub.`);
      continue;
    }
    const { workflow_runs: [last] } = await api(`${item.file}/runs?event=schedule&per_page=1`);
    const problem = staleness(item, last?.created_at, workflow.created_at, Date.now());
    if (problem) problems.push(problem);
  }
  if (problems.length === 0) {
    console.log('Verificações agendadas em dia.');
    return;
  }
  const text = ['Uma verificação automática deixou de rodar no prazo:', '', ...problems.map(p => `- ${p}`), '',
    'Para rodar agora: aba Actions, escolha a verificação e use «Run workflow». Este aviso fecha sozinho quando ela voltar.', ''].join('\n');
  console.log(text);
  if (reportPath) writeFileSync(reportPath, text);
  process.exitCode = 1;
}

if (process.argv[2] === '--self-test') selfTest();
else await main(process.argv[2]);
