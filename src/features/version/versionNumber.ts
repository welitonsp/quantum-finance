/** Numeração do app. Lido pela tela, pelo build e pela conferência do CI: sem dependências. */

const FORMAT = /^(\d+)\.(\d+)\.(\d+)$/;

function parse(version: string): [number, number, number] {
  const match = FORMAT.exec(version);
  if (!match) throw new Error(`Versão fora do formato 1.2.3: ${version}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Da mais antiga para a mais nova (1.9.0 vem antes de 1.10.0). */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parse(a), parse(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

export function latestVersion(versions: readonly string[]): string {
  const latest = [...versions].sort((a, b) => compareVersions(b, a))[0];
  if (!latest) throw new Error('Nenhuma nota de versão encontrada.');
  return latest;
}

/** Números aceitos depois de uma versão: correção, novidade ou mudança grande. */
export function nextVersions(version: string): { fix: string; feature: string; major: string } {
  const [major, minor, patch] = parse(version);
  return { fix: `${major}.${minor}.${patch + 1}`, feature: `${major}.${minor + 1}.0`, major: `${major + 1}.0.0` };
}

export function follows(previous: string, next: string): boolean {
  return Object.values(nextVersions(previous)).includes(next);
}
