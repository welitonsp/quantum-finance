// CORS da função quantum-ai (auditoria de 17/12/2026): só o app, as prévias do
// projeto na Vercel e localhost podem ler as respostas pelo navegador.
import { describe, expect, it } from 'vitest';
import {
  corsHeadersFor,
  isAllowedOrigin,
  parseExtraOrigins,
} from '../../supabase/functions/quantum-ai/cors';

describe('CORS da função de IA', () => {
  it('libera o domínio oficial do app', () => {
    expect(isAllowedOrigin('https://quantum-finance-pi.vercel.app')).toBe(true);
  });

  it('libera as prévias da Vercel do próprio projeto', () => {
    expect(isAllowedOrigin('https://quantum-finance-git-fi-58f69e-weliton-soares-pinheiros-projects.vercel.app')).toBe(true);
    expect(isAllowedOrigin('https://quantum-finance-abc123xyz-weliton-soares-pinheiros-projects.vercel.app')).toBe(true);
  });

  it('libera localhost e 127.0.0.1 em qualquer porta', () => {
    expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedOrigin('http://127.0.0.1:4173')).toBe(true);
    expect(isAllowedOrigin('http://localhost')).toBe(true);
  });

  it('recusa outros sites, inclusive imitações do domínio', () => {
    for (const origin of [
      'https://site-estranho.example',
      'https://quantum-finance-pi.vercel.app.evil.com',
      'https://evil-quantum-finance-pi.vercel.app',
      'https://quantum-finance-x-outro-time.vercel.app',
      'https://quantum-finance-x-weliton-soares-pinheiros-projects.vercel.app.evil.com',
      'http://quantum-finance-pi.vercel.app',
      'http://localhost.evil.com',
      'null',
      '',
    ]) {
      expect(isAllowedOrigin(origin), origin).toBe(false);
    }
    expect(isAllowedOrigin(null)).toBe(false);
    expect(isAllowedOrigin(undefined)).toBe(false);
  });

  it('aceita domínios extras do secret ALLOWED_ORIGINS, só https', () => {
    const extra = parseExtraOrigins(' https://app.exemplo.com.br/ , http://inseguro.com, lixo, https://b.com:8443 ');
    expect(extra).toEqual(['https://app.exemplo.com.br', 'https://b.com:8443']);
    expect(isAllowedOrigin('https://app.exemplo.com.br', extra)).toBe(true);
    expect(isAllowedOrigin('http://inseguro.com', extra)).toBe(false);
    expect(parseExtraOrigins(undefined)).toEqual([]);
  });

  it('devolve a própria origem liberada e nunca "*"', () => {
    const ok = corsHeadersFor('https://quantum-finance-pi.vercel.app');
    expect(ok['Access-Control-Allow-Origin']).toBe('https://quantum-finance-pi.vercel.app');
    expect(ok.Vary).toBe('Origin');
    const bad = corsHeadersFor('https://site-estranho.example');
    expect(bad['Access-Control-Allow-Origin']).toBeUndefined();
    expect(Object.values(bad)).not.toContain('*');
  });
});
