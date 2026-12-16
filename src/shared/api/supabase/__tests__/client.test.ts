import { describe, expect, it, vi } from 'vitest';
import { createSupabaseForAccessToken, isPrivilegedKey, isSupabaseConfigured, resolveSupabaseConfig } from '../client';

const b64url = (obj: unknown) =>
  btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fakeJwt = (role: string) => `${b64url({ alg: 'HS256' })}.${b64url({ role })}.assinatura`;

describe('supabase client config', () => {
  it('sem variáveis: não configurado e sem erro', () => {
    expect(isSupabaseConfigured({})).toBe(false);
    expect(resolveSupabaseConfig({})).toBeNull();
  });

  it('aceita URL https e chave anon', () => {
    const cfg = resolveSupabaseConfig({
      VITE_SUPABASE_URL: 'https://abc.supabase.co/',
      VITE_SUPABASE_ANON_KEY: fakeJwt('anon'),
    });
    expect(cfg?.url).toBe('https://abc.supabase.co');
  });

  it('aceita chave publishable nova', () => {
    expect(isPrivilegedKey('sb_publishable_xyz')).toBe(false);
  });

  it('recusa service_role e sb_secret no bundle', () => {
    expect(isPrivilegedKey(fakeJwt('service_role'))).toBe(true);
    expect(isPrivilegedKey('sb_secret_xyz')).toBe(true);
    expect(() => resolveSupabaseConfig({
      VITE_SUPABASE_URL: 'https://abc.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_secret_xyz',
    })).toThrow(/privilegiada/);
  });

  it('recusa http fora de localhost e não ecoa a chave no erro', () => {
    expect(() => resolveSupabaseConfig({
      VITE_SUPABASE_URL: 'http://abc.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_segredo',
    })).toThrow(/https/);
    try {
      resolveSupabaseConfig({ VITE_SUPABASE_URL: 'nao-e-url', VITE_SUPABASE_ANON_KEY: 'sb_publishable_segredo' });
    } catch (e) {
      expect(String(e)).not.toContain('segredo');
    }
  });

  it('permite http em localhost (Supabase local)', () => {
    expect(resolveSupabaseConfig({
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_local',
    })?.url).toBe('http://127.0.0.1:54321');
  });
});

it('fixa o mesmo titular nas chamadas REST sucessivas sem recorrer à sessão global', async () => {
  const fetcher = vi.fn(async (_url: unknown, _init?: RequestInit) =>
    new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }),
  );
  vi.stubEnv('VITE_SUPABASE_URL', 'https://quantum-synthetic.invalid');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_fixture');
  vi.stubGlobal('fetch', fetcher);
  try {
    const a = createSupabaseForAccessToken('fixture-a');
    const b = createSupabaseForAccessToken('fixture-b');
    await a.from('transactions').select('id');
    await b.from('transactions').select('id');
    await a.from('transactions').select('id');
    expect(fetcher.mock.calls.map(([, init]) => new Headers(init?.headers).get('Authorization')))
      .toEqual(['Bearer fixture-a', 'Bearer fixture-b', 'Bearer fixture-a']);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
