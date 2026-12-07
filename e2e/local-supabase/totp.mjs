import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

export async function stableTotp(secret) {
  const remaining = 30_000 - Date.now() % 30_000;
  if (remaining < 5000) await new Promise((resolve) => setTimeout(resolve, remaining + 250));

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = Array.from(secret.replace(/=+$/, '').toUpperCase(), (char) => {
    const index = alphabet.indexOf(char);
    assert.ok(index >= 0, 'Segredo TOTP da conta de teste inválido');
    return index.toString(2).padStart(5, '0');
  }).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', key).update(counter).digest();
  const offset = hash.at(-1) & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
