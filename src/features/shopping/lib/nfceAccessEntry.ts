import { isValidChaveAcesso } from './nfceParser';

const GO_KEY_PORTAL = 'https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfe/consulta-completa';
// Informe Técnico 2025.003: consulta Goiás passou para nfeweb via HTTPS.
const GO_QR_PORTAL = 'https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe';
const LEGACY_QR_ORIGINS = new Set(['http://nfe.sefaz.go.gov.br', 'https://nfe.sefaz.go.gov.br']);

function officialQrUrl(param: string): string {
  const url = new URL(GO_QR_PORTAL);
  url.searchParams.set('p', param);
  return url.href;
}

interface AccessEntry {
  key: string;
  consultationUrl: string;
  mode: 'key' | 'qr';
  directConsultationUrl?: string;
}

function isGoNfceKey(key: string): boolean {
  return isValidChaveAcesso(key) && key.startsWith('52') && key.slice(20, 22) === '65';
}

export function parseGoNfceAccessEntry(raw: string): AccessEntry | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const digits = trimmed.replace(/\s+/g, '');
  if (isGoNfceKey(digits)) {
    // QR v3, emissão normal em produção. Contingência exige dados
    // adicionais do QR impresso, então mantém só a consulta por formulário.
    const direct = digits[34] === '1' ? { directConsultationUrl: officialQrUrl(`${digits}|3|1`) } : {};
    return { key: digits, consultationUrl: GO_KEY_PORTAL, mode: 'key', ...direct };
  }

  try {
    const url = new URL(trimmed);
    const official = new URL(GO_QR_PORTAL);
    if ((url.origin !== official.origin && !LEGACY_QR_ORIGINS.has(url.origin)) || url.pathname !== official.pathname || url.username || url.password) return null;
    const params = url.searchParams.getAll('p');
    const param = params.length === 1 ? params[0] ?? '' : '';
    const key = param.split('|')[0] ?? '';
    if (!isGoNfceKey(key)) return null;
    return { key, consultationUrl: officialQrUrl(param), mode: 'qr' };
  } catch {
    return null;
  }
}
