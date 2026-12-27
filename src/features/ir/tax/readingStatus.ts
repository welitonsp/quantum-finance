export interface Reading {
  id: string;
  url: string;
  checkedAt: string;
  failed: boolean;
  lastSuccess: string | null;
}

function validDate(value: string) {
  return Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

const format = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
});

export function readingStatus(row: Reading | undefined, now: number) {
  if (!row || !validDate(row.checkedAt) || Date.parse(row.checkedAt) > now) return 'Sem registro publicado.';
  const { checkedAt, lastSuccess, failed } = row;
  if (lastSuccess !== null && (!validDate(lastSuccess) || lastSuccess > checkedAt)) return 'Data inconsistente.';
  if (!failed && lastSuccess !== checkedAt) return 'Data inconsistente.';
  const date = format.format(Date.parse(checkedAt));
  const stale = now - Date.parse(checkedAt) > 8 * 86_400_000 ? ' Registro com mais de 8 dias.' : '';
  if (!failed) return `Leitura concluída em ${date}.${stale}`;
  const prior = lastSuccess ? `Último sucesso em ${format.format(Date.parse(lastSuccess))}.` : 'Sem leitura anterior registrada.';
  return `Falha em ${date}. ${prior}${stale}`;
}
