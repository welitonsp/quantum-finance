// supabase/functions/lembrete-contas/index.ts
// Entrega os avisos da fila push_outbox (montados no banco por
// queue_bill_reminders e request_test_push) aos aparelhos do usuário.
//
// Segurança:
//  * só o banco chama: exige o x-call-token guardado em push_server. O gateway
//    não confere JWT aqui (verify_jwt desligado) porque o pg_net não tem um;
//  * o corpo do pedido é ignorado: ninguém escolhe destinatário nem texto;
//  * a chave privada VAPID nasce aqui na primeira execução e fica em push_server,
//    que nenhum papel da API consegue ler;
//  * só envia para serviços de aviso conhecidos (isPushServiceUrl);
//  * log só com contagens e códigos.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { encryptPayload, generateVapidKeys, parseTarget, vapidHeader, type VapidKeys } from './webPush.ts';

const APP_URL = 'https://quantum-finance-pi.vercel.app';
/** Aviso parado há mais tempo que isto já não interessa. */
const MAX_AGE_MS = 6 * 3600 * 1000;
/** Teto de avisos por execução (hoje é um por usuário). Se encher, o log avisa. */
const MAX_BATCH = 500;
/** Formato do call_token gravado no banco: 64 hexadecimais. */
const TOKEN_RE = /^[0-9a-f]{64}$/;

function serverKey(): string {
  try {
    const named = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    if (named['default']) return named['default'];
  } catch { /* formato antigo: usa a chave abaixo */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

async function sameSecret(a: string, b: string): Promise<boolean> {
  const digest = async (v: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]!), 0) === 0;
}

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'method' });
  // Pedido sem código no formato certo nem chega ao banco.
  const callToken = req.headers.get('x-call-token') ?? '';
  if (!TOKEN_RE.test(callToken)) return reply(401, { error: 'token' });
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', serverKey(), { auth: { persistSession: false } });
  try {
    const { data: server, error } = await db.from('push_server')
      .select('call_token, vapid_public_key, vapid_private_jwk').single();
    if (error) throw new Error(`config_${error.code}`);
    if (!await sameSecret(callToken, server.call_token)) return reply(401, { error: 'token' });

    if (!server.vapid_public_key) {
      const fresh = await generateVapidKeys();
      // Só grava se ainda estiver vazio: duas execuções não trocam a chave.
      const { error: saveError } = await db.from('push_server')
        .update({ vapid_public_key: fresh.publicKey, vapid_private_jwk: fresh.privateJwk })
        .eq('id', true).is('vapid_public_key', null);
      if (saveError) throw new Error(`vapid_${saveError.code}`);
      const { data: saved, error: readError } = await db.from('push_server')
        .select('vapid_public_key, vapid_private_jwk').single();
      if (readError) throw new Error(`vapid_${readError.code}`);
      Object.assign(server, saved);
    }
    const keys: VapidKeys = { publicKey: server.vapid_public_key, privateJwk: server.vapid_private_jwk };

    // Marca antes de enviar: na dúvida, perde um aviso em vez de repetir.
    const { data: waiting, error: waitingError } = await db.from('push_outbox').select('id')
      .is('claimed_at', null).gt('created_at', new Date(Date.now() - MAX_AGE_MS).toISOString())
      .order('created_at').limit(MAX_BATCH);
    if (waitingError) throw new Error(`queue_${waitingError.code}`);
    if (waiting?.length === MAX_BATCH) console.error('[lembrete-contas]', JSON.stringify({ op: 'queue', code: 'batch_full' }));
    const { data: queue, error: claimError } = await db.from('push_outbox')
      .update({ claimed_at: new Date().toISOString() })
      .in('id', (waiting ?? []).map(({ id }) => id)).is('claimed_at', null)
      .select('user_id, title, body, dedupe_key');
    if (claimError) throw new Error(`claim_${claimError.code}`);

    let sent = 0, removed = 0;
    const failures: Record<string, number> = {};
    for (const item of queue ?? []) {
      const { data: devices, error: deviceError } = await db.from('push_tokens').select('token').eq('user_id', item.user_id);
      if (deviceError) throw new Error(`devices_${deviceError.code}`);
      // Aviso de extrato abre a tela Hoje; os demais, Contas a pagar.
      const page = String(item.dedupe_key ?? '').startsWith('extrato-') ? 'dashboard' : 'contas-a-pagar';
      const message = JSON.stringify({ title: item.title, body: item.body, page });
      for (const { token } of devices ?? []) {
        const target = parseTarget(token);
        let status = 'invalid';
        if (target) {
          try {
            const res = await fetch(target.endpoint, {
              method: 'POST',
              redirect: 'manual',
              signal: AbortSignal.timeout(8000),
              headers: {
                Authorization: await vapidHeader(target.endpoint, keys, APP_URL, Math.floor(Date.now() / 1000)),
                'Content-Encoding': 'aes128gcm',
                'Content-Type': 'application/octet-stream',
                TTL: '43200',
                Urgency: 'normal',
              },
              body: await encryptPayload(target, message),
            });
            await res.body?.cancel();
            if (res.ok) { sent++; continue; }
            status = String(res.status);
          } catch { status = 'network'; }
        }
        // Aparelho que cancelou os avisos: a inscrição não volta a valer.
        if (status === '404' || status === '410' || status === 'invalid') {
          await db.from('push_tokens').delete().eq('user_id', item.user_id).eq('token', token);
          removed++;
        } else {
          failures[status] = (failures[status] ?? 0) + 1;
        }
      }
    }
    if (Object.keys(failures).length) console.error('[lembrete-contas]', JSON.stringify({ op: 'send', failures }));
    return reply(200, { sent, removed, failures });
  } catch (err) {
    console.error('[lembrete-contas]', JSON.stringify({ op: 'run', code: err instanceof Error ? err.message.slice(0, 60) : 'unknown' }));
    return reply(500, { error: 'internal' });
  }
});
