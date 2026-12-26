import { describe, expect, it } from 'vitest';
import { normalizeTotpCode } from '../mfa';

describe('normalizeTotpCode', () => {
  it('aceita 6 dígitos exatos', () => {
    expect(normalizeTotpCode('123456')).toBe('123456');
  });

  it('tolera espaços de colagem (apps mostram "123 456")', () => {
    expect(normalizeTotpCode('123 456')).toBe('123456');
    expect(normalizeTotpCode(' 123456 ')).toBe('123456');
  });

  it('rejeita tamanhos errados, letras e vazio', () => {
    expect(normalizeTotpCode('12345')).toBeNull();
    expect(normalizeTotpCode('1234567')).toBeNull();
    expect(normalizeTotpCode('12345a')).toBeNull();
    expect(normalizeTotpCode('')).toBeNull();
    expect(normalizeTotpCode('abc def')).toBeNull();
  });
});
