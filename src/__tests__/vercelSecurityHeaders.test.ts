// Garante que os headers de segurança da Vercel continuam coerentes com o index.html:
// o script inline de tema só roda se o hash dele estiver na CSP.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface VercelHeader { key: string; value: string }
interface VercelConfig { headers: { source: string; headers: VercelHeader[] }[] }

const root = resolve(__dirname, '../..');
const config = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8')) as VercelConfig;
const global = config.headers.find((h) => h.source === '/(.*)');
const header = (key: string) => global?.headers.find((h) => h.key === key)?.value ?? '';

describe('vercel.json — headers de segurança', () => {
  it('a CSP autoriza exatamente os scripts inline do index.html (por hash)', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? '');
    expect(inline.length).toBeGreaterThan(0);
    const csp = header('Content-Security-Policy');
    for (const code of inline) {
      const hash = createHash('sha256').update(code).digest('base64');
      expect(csp).toContain(`'sha256-${hash}'`);
    }
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
  });

  it('libera só o projeto Supabase do app, a busca do IPCA no IBGE e nada além da lista conhecida', () => {
    const csp = header('Content-Security-Policy');
    const connect = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src')) ?? '';
    // Trocou o projeto em .env.production? Troque também no vercel.json.
    const url = /^VITE_SUPABASE_URL=(.+)$/m.exec(readFileSync(resolve(root, '.env.production'), 'utf8'))?.[1]?.trim() ?? '';
    expect(url).toMatch(/^https:\/\/[a-z]+\.supabase\.co$/);
    expect(connect.split(/\s+/).slice(1).sort()).toEqual([
      "'self'",
      'https://api.pwnedpasswords.com',
      'https://apisidra.ibge.gov.br',
      'https://fonts.googleapis.com',
      'https://fonts.gstatic.com',
      url,
      url.replace('https:', 'wss:'),
    ].sort());
  });

  it('bloqueia iframe, plugins e base/form para outros sites', () => {
    const csp = header('Content-Security-Policy');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(header('X-Frame-Options')).toBe('DENY');
  });

  it('liga HSTS, nosniff, Referrer-Policy e Permissions-Policy', () => {
    expect(header('Strict-Transport-Security')).toMatch(/max-age=\d{8,}/);
    expect(header('X-Content-Type-Options')).toBe('nosniff');
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  });

  it('permite câmera apenas na própria origem e preserva os demais bloqueios', () => {
    expect(header('Permissions-Policy')).toBe(
      'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    );
  });
});

it('restringe a permissão de WebAssembly ao worker local de OCR', () => {
  const entries = config.headers.filter(entry => entry.headers.some(h => h.value.includes('wasm-unsafe-eval')));
  expect(entries.map(entry => entry.source)).toEqual(['/workers/ocr-v7.js']);
  const policy = entries[0]?.headers.find(h => h.key === 'Content-Security-Policy')?.value;
  expect(policy).toContain("connect-src 'self';");
  expect(policy).not.toContain("'unsafe-eval'");
});
