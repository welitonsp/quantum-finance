// Lê o corpo do pedido sem confiar no tamanho anunciado: para assim que passa do
// teto, antes de interpretar o JSON, consultar a cota ou chamar o provedor.
// Um pedido legítimo (100 linhas de 256 caracteres) fica abaixo de 100 KB.
export const MAX_BODY_BYTES = 256 * 1024;

export async function readJsonBody(req: Request, maxBytes = MAX_BODY_BYTES): Promise<
  { ok: true; body: unknown } | { ok: false; reason: 'too_large' | 'invalid' }
> {
  if (Number(req.headers.get('Content-Length') ?? 0) > maxBytes) return { ok: false, reason: 'too_large' };
  if (!req.body) return { ok: false, reason: 'invalid' };
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return { ok: false, reason: 'too_large' };
      }
      text += decoder.decode(value, { stream: true });
    }
    return { ok: true, body: JSON.parse(text + decoder.decode()) };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}
