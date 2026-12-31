#!/usr/bin/env node
// Todo PR que muda o app traz uma nota de versão com o número seguinte ao da main.
// Uso: node scripts/check-release-note.mjs <commit-base>
import { execFileSync } from 'node:child_process';
import { latestVersion, nextVersions } from '../src/features/version/versionNumber.ts';

const NOTES = 'src/features/version/notes/';
const base = process.argv[2] ?? 'origin/main';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);

const changesApp = file =>
  /^(src\/|public\/|supabase\/(migrations|functions)\/|index\.html$)/.test(file)
  && !file.startsWith(NOTES)
  && !/(\.test\.|\.spec\.|\/__tests__\/|^src\/tests?\/)/.test(file);
const versionsAt = ref => git('ls-tree', '--name-only', ref, NOTES).map(f => f.slice(NOTES.length).replace(/\.json$/, ''));

const changed = git('diff', '--name-only', '--no-renames', base, 'HEAD').filter(changesApp);
const before = versionsAt(base);
const now = versionsAt('HEAD');
const added = now.filter(v => !before.includes(v));
const removed = before.filter(v => !now.includes(v));

const fail = message => { console.error(`Nota de versão: ${message}`); process.exit(1); };

if (removed.length > 0) fail(`não apague nem renomeie as notas já publicadas (${removed.join(', ')}).`);
if (before.length === 0) { console.log('Nota de versão: primeira publicação das notas.'); process.exit(0); }

const next = nextVersions(latestVersion(before));
const howTo = `A main está na ${latestVersion(before)}. Crie ${NOTES}${next.feature}.json (novidade) ou ${NOTES}${next.fix}.json (correção). Modelo e regra em AGENTS.md.`;

if (added.length > 1) fail(`uma nota por PR; este traz ${added.join(', ')}. ${howTo}`);
if (added.length === 0) {
  if (changed.length > 0) fail(`este PR muda o app e não traz a nota. ${howTo}`);
  console.log('Nota de versão: nada muda no app, nota dispensada.');
} else if (!Object.values(next).includes(added[0])) {
  fail(`${added[0]} não é o número seguinte. ${howTo}`);
} else {
  console.log(`Nota de versão: ${added[0]} ok.`);
}
