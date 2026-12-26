import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const APP_URL = 'http://localhost:5173';

/** Endereço e chaves do Supabase local, gravados por e2e/local-supabase/start.sh. */
export function localSupabase(): { API_URL: string; ANON_KEY: string; SERVICE_ROLE_KEY: string } {
  const file = process.env.QF_SUPABASE_STATUS_FILE ?? join(tmpdir(), 'qf-e2e-supabase', 'status.json');
  if (!existsSync(file)) {
    throw new Error('Supabase local não está no ar. Rode: bash e2e/local-supabase/start.sh');
  }
  const { env } = JSON.parse(readFileSync(file, 'utf8'));
  // Estes testes criam e apagam contas: só podem apontar para esta máquina.
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(env.API_URL)) {
    throw new Error('Os testes E2E só rodam contra um Supabase local.');
  }
  return env;
}
