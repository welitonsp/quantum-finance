import { isValidChaveAcesso } from './nfceParser';

const GO_KEY_PORTAL = 'https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfe/consulta-completa';
const GO_QR_PORTAL = 'https://nfe.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe';

interface AccessEntry {
  key: string;
  consultationUrl: string;
  mode: 'key' | 'qr';
}

function isGoNfceKey(key: string): boolean {
  return isValidChaveAcesso(key) && key.startsWith('52') && key.slice(20, 22) === '65';
}

export function parseGoNfceAccessEntry(raw: string): AccessEntry | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const digits = trimmed.replace(/\s+/g, '');
  if (isGoNfceKey(digits)) return { key: digits, consultationUrl: GO_KEY_PORTAL, mode: 'key' };

  try {
    const url = new URL(trimmed);
    const official = new URL(GO_QR_PORTAL);
    if (url.origin !== official.origin || url.pathname !== official.pathname || url.username || url.password) return null;
    const params = url.searchParams.getAll('p');
    const param = params.length === 1 ? params[0] ?? '' : '';
    const key = param.split('|')[0] ?? '';
    if (!isGoNfceKey(key)) return null;
    official.searchParams.set('p', param);
    return { key, consultationUrl: official.href, mode: 'qr' };
  } catch {
    return null;
  }
}
