// Web Push sem dependências: assinatura VAPID (RFC 8292) e cifra aes128gcm
// (RFC 8291/8188) com o WebCrypto. O aviso viaja cifrado; o serviço do navegador
// (Apple, Google, Mozilla) não consegue ler. Puro, para o Vitest também testar.

type Bytes = Uint8Array<ArrayBuffer>;

export interface PushTarget { endpoint: string; p256dh: string; auth: string }
export interface VapidKeys { publicKey: string; privateJwk: JsonWebKey }

const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const;
const text = (value: string): Bytes => new TextEncoder().encode(value) as Bytes;

export function toB64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64Url(value: string): Bytes {
  const bin = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, c => c.charCodeAt(0)) as Bytes;
}

function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** Só os serviços de aviso dos navegadores: um endereço forjado não vira chamada do servidor. */
export function isPushServiceUrl(raw: string): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return url.hostname === 'fcm.googleapis.com'
    || url.hostname === 'updates.push.services.mozilla.com'
    || url.hostname.endsWith('.push.apple.com')
    || url.hostname.endsWith('.notify.windows.com');
}

/** Lê a inscrição gravada em push_tokens (JSON do navegador); null se inválida. */
export function parseTarget(token: string): PushTarget | null {
  try {
    const raw = JSON.parse(token) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    const { endpoint } = raw;
    const p256dh = raw.keys?.p256dh;
    const auth = raw.keys?.auth;
    if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
    if (!isPushServiceUrl(endpoint) || fromB64Url(p256dh).length !== 65 || fromB64Url(auth).length !== 16) return null;
    return { endpoint, p256dh, auth };
  } catch {
    return null;
  }
}

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { publicKey: toB64Url(raw), privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey) };
}

export async function vapidHeader(endpoint: string, keys: VapidKeys, subject: string, nowSeconds: number): Promise<string> {
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (value: unknown) => toB64Url(text(JSON.stringify(value)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: nowSeconds + 12 * 3600, sub: subject })}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(unsigned));
  return `vapid t=${unsigned}.${toB64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

/** `fixed` existe só para conferir com o exemplo publicado na RFC 8291. */
export async function encryptPayload(
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  message: string,
  fixed?: { salt: Bytes; keys: CryptoKeyPair },
): Promise<Bytes> {
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const own = fixed?.keys ?? await crypto.subtle.generateKey(P256, true, ['deriveBits']) as CryptoKeyPair;
  const ownPublic = new Uint8Array(await crypto.subtle.exportKey('raw', own.publicKey));
  const deviceRaw = fromB64Url(target.p256dh);
  const devicePublic = await crypto.subtle.importKey('raw', deviceRaw, P256, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: devicePublic }, own.privateKey, 256));

  const ikm = await hkdf(fromB64Url(target.auth), shared, concat(text('WebPush: info\0'), deviceRaw, ownPublic), 32);
  const cek = await hkdf(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, text('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // 0x02 marca o único (e último) bloco
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(text(message), new Uint8Array([2])));
  const header = concat(salt, new Uint8Array([0, 0, 16, 0, ownPublic.length]), ownPublic);
  return concat(header, new Uint8Array(body));
}
