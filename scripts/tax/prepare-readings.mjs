// Uso na branch do PR: gh run view RUN_ID --job JOB_ID --log | node scripts/tax/prepare-readings.mjs
// Só prepara o arquivo local. Conferir a origem e o resumo do monitor antes da revisão.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function valid(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === value;
}

export function prepareReadings(log, sources, published, now) {
  const marker = 'IRPF_SOURCE_READINGS=';
  const lines = log.split(/\r?\n/).filter(line => line.includes(marker));
  if (lines.length !== 1 || lines[0].split(marker).length !== 2) throw new Error('Esperada uma única coleta no log.');
  let rows;
  try {
    rows = JSON.parse(lines[0].split(marker).at(-1));
  } catch {
    throw new Error('Registro de coleta inválido.');
  }
  if (!Array.isArray(rows) || !rows.length || rows.length !== sources.length) {
    throw new Error('Quantidade de fontes divergente.');
  }
  const stamp = rows[0]?.checkedAt;
  if (!valid(stamp) || Date.parse(stamp) > now
    || published.some(row => !valid(row.checkedAt) || row.checkedAt >= stamp)) {
    throw new Error('A coleta deve ser válida, nova e sem data futura.');
  }
  return sources.map(({ id, url }) => {
    const row = rows.find(item => item?.id === id);
    if (!row || row.url !== url || row.checkedAt !== stamp || typeof row.failed !== 'boolean'
      || Object.keys(row).length !== 5) throw new Error('Fonte ou campos divergentes: ' + id);
    const { failed, lastSuccess } = row;
    if (failed ? lastSuccess !== null && (!valid(lastSuccess) || lastSuccess >= stamp) : lastSuccess !== stamp) {
      throw new Error('Histórico incompatível com o resultado: ' + id);
    }
    const previous = published.find(item => item.id === id && item.url === url)?.lastSuccess;
    if (previous && (!lastSuccess || lastSuccess < previous)) throw new Error('Perda de histórico: ' + id);
    return { id, url, checkedAt: stamp, failed, lastSuccess };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = new URL('../../docs/tax/', import.meta.url);
  const target = new URL('source-readings.json', dir);
  const { sources } = JSON.parse(readFileSync(new URL('monitored-sources.json', dir), 'utf8'));
  const published = JSON.parse(readFileSync(target, 'utf8'));
  const readings = prepareReadings(readFileSync(0, 'utf8'), sources, published, Date.now());
  writeFileSync(target, JSON.stringify(readings, null, 2) + '\n');
}
