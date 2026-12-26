import { describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES, readJsonBody } from '../../supabase/functions/quantum-ai/requestBody';

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request('https://f.example/quantum-ai', { method: 'POST', body, headers });

describe('corpo do pedido à IA', () => {
  it('lê um pedido normal, com acentos', async () => {
    expect(await readJsonBody(post(JSON.stringify({ op: 'chat', prompt: 'Alimentação?' }))))
      .toEqual({ ok: true, body: { op: 'chat', prompt: 'Alimentação?' } });
  });

  it('aceita o maior lote legítimo', async () => {
    const transactions = Array.from({ length: 100 }, (_, i) => ({ id: `id-${i}`, description: 'á'.repeat(256), value_cents: 1 }));
    expect((await readJsonBody(post(JSON.stringify({ op: 'categorize', transactions })))).ok).toBe(true);
  });

  it('recusa acima do teto, com ou sem tamanho anunciado', async () => {
    expect(await readJsonBody(post(JSON.stringify('x'.repeat(MAX_BODY_BYTES))))).toEqual({ ok: false, reason: 'too_large' });
    expect(await readJsonBody(post('{}', { 'Content-Length': String(MAX_BODY_BYTES + 1) }))).toEqual({ ok: false, reason: 'too_large' });
  });

  it('recusa JSON inválido e corpo vazio', async () => {
    expect(await readJsonBody(post('{'))).toEqual({ ok: false, reason: 'invalid' });
    expect(await readJsonBody(new Request('https://f.example', { method: 'POST' }))).toEqual({ ok: false, reason: 'invalid' });
  });
});
