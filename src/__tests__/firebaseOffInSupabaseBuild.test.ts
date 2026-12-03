import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { __firebaseDesligado as mod } from '../shared/api/firebase/firebaseDesligado';

describe('build Supabase sem o SDK do Firebase', () => {
  it('o plugin está registrado no vite.config e só age no build', () => {
    const cfg = readFileSync('vite.config.ts', 'utf8');
    expect(cfg).toMatch(/firebaseOffInSupabaseBuild\(\),/);
    expect(cfg).toMatch(/name: 'firebase-off-in-supabase-build',\s*apply: 'build'/);
    expect(cfg).toContain("syntheticNamedExports: '__firebaseDesligado'");
  });

  it('qualquer nome importado existe, mas chamar ou instanciar falha alto', () => {
    const initializeApp = mod['initializeApp'] as () => unknown;
    expect(typeof initializeApp).toBe('function');
    expect(() => initializeApp()).toThrow(/Firebase desligado/);
    const Provider = mod['GoogleAuthProvider'] as new () => unknown;
    expect(() => new Provider()).toThrow(/Firebase desligado/);
  });

  it('checagens comuns não quebram: instanceof, propriedades e await', async () => {
    const Timestamp = mod['Timestamp'] as new () => unknown;
    expect({} instanceof Timestamp).toBe(false);
    expect(typeof (Timestamp as unknown as { fromDate: unknown }).fromDate).toBe('function');
    expect((mod as { then?: unknown }).then).toBeUndefined();
    await expect(Promise.resolve(mod)).resolves.toBe(mod);
  });
});
