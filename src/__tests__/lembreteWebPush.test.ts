// @vitest-environment node
// Envio do lembrete (função lembrete-contas): cifra e assinatura conferidas com o
// exemplo publicado na RFC 8291 e com a chave pública gerada.
import { describe, expect, it } from 'vitest';
import {
  encryptPayload, fromB64Url, generateVapidKeys, isPushServiceUrl, parseTarget, toB64Url, vapidHeader,
} from '../../supabase/functions/lembrete-contas/webPush';

// RFC 8291, apêndice A (valores públicos de exemplo)
const RFC = {
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  message: 'When I grow up, I want to be a watermelon',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

describe('cifra do aviso', () => {
  it('reproduz o exemplo da RFC 8291', async () => {
    const pub = fromB64Url(RFC.asPublic);
    const x = toB64Url(pub.slice(1, 33));
    const y = toB64Url(pub.slice(33));
    const alg = { name: 'ECDH', namedCurve: 'P-256' };
    const keys = {
      publicKey: await crypto.subtle.importKey('raw', pub, alg, true, []),
      privateKey: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, d: RFC.asPrivate }, alg, false, ['deriveBits']),
    };
    const out = await encryptPayload({ p256dh: RFC.uaPublic, auth: RFC.auth }, RFC.message, { salt: fromB64Url(RFC.salt), keys });
    expect(toB64Url(out)).toBe(RFC.body);
  });

  it('usa sal e chave novos a cada aviso', async () => {
    const target = { p256dh: RFC.uaPublic, auth: RFC.auth };
    const [a, b] = await Promise.all([encryptPayload(target, 'oi'), encryptPayload(target, 'oi')]);
    expect(toB64Url(a)).not.toBe(toB64Url(b));
  });
});

describe('assinatura VAPID', () => {
  it('assina para a origem do serviço e confere com a chave pública', async () => {
    const keys = await generateVapidKeys();
    const header = await vapidHeader('https://web.push.apple.com/abc', keys, 'https://app.example', 1_000);
    const [, token, k] = /^vapid t=(.+), k=(.+)$/.exec(header) ?? [];
    expect(k).toBe(keys.publicKey);
    const [h = '', p = '', s = ''] = (token ?? '').split('.');
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({
      aud: 'https://web.push.apple.com', exp: 1_000 + 12 * 3600, sub: 'https://app.example',
    });
    const alg = { name: 'ECDSA', namedCurve: 'P-256' };
    const pub = await crypto.subtle.importKey('raw', fromB64Url(keys.publicKey), alg, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, fromB64Url(s), new TextEncoder().encode(`${h}.${p}`))).toBe(true);
  });
});

describe('destino do aviso', () => {
  it('aceita só os serviços dos navegadores', () => {
    for (const ok of ['https://web.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-by3p.notify.windows.com/w/?token=x']) {
      expect(isPushServiceUrl(ok), ok).toBe(true);
    }
    for (const bad of ['http://web.push.apple.com/x', 'https://web.push.apple.com:8443/x', 'https://push.apple.com.evil.com/x', 'https://a:b@web.push.apple.com/x', 'https://169.254.169.254/', 'nada']) {
      expect(isPushServiceUrl(bad), bad).toBe(false);
    }
  });

  it('recusa inscrição com formato inválido', () => {
    const keys = { p256dh: RFC.uaPublic, auth: RFC.auth };
    const endpoint = 'https://web.push.apple.com/x';
    expect(parseTarget(JSON.stringify({ endpoint, keys }))).toEqual({ endpoint, ...keys });
    expect(parseTarget(JSON.stringify({ endpoint: 'https://evil.example/x', keys }))).toBeNull();
    expect(parseTarget(JSON.stringify({ endpoint, keys: { ...keys, auth: 'AAAA' } }))).toBeNull();
    expect(parseTarget('token-antigo-do-fcm')).toBeNull();
  });
});
