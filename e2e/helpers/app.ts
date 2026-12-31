/**
 * Base dos testes E2E: cada teste recebe uma conta nova no Supabase local, já com
 * o autenticador confirmado (aal2) e a sessão aberta no navegador. As contas são
 * isoladas pela RLS, então um teste não enxerga os dados do outro.
 *
 * O login pela tela (senha, cadastro do autenticador e código) é coberto por
 * e2e/local-supabase/mfa-ui.mjs.
 */
import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page, type Route } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { stableTotp } from '../local-supabase/totp.mjs';
import { APP_URL, localSupabase } from './stack';

export { expect };

const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = localSupabase();
const memoryAuth = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
const admin = createClient(API_URL, SERVICE_ROLE_KEY, memoryAuth);
// Mesmo nome que o supabase-js usa no navegador para guardar a sessão.
const SESSION_KEY = `sb-${new URL(API_URL).hostname.split('.')[0]}-auth-token`;

type Row = Record<string, unknown>;

function must<R extends { data: unknown; error: { message: string } | null }>(
  result: R, what: string,
): NonNullable<Extract<R, { error: null }>['data']> {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data as NonNullable<Extract<R, { error: null }>['data']>;
}

/** Grava linhas como o servidor, para tabelas sem `user_id` ou com mais de uma pessoa. */
export async function insert(table: string, rows: Row[]): Promise<Row[]> {
  return must(await admin.from(table).insert(rows).select('*'), `semear ${table}`) as Row[];
}

export interface SeedTransaction {
  description: string;
  value_cents: number;
  date: string;
  type?: 'entrada' | 'saida' | 'transferencia';
  category?: string;
  account_id?: string;
  card_id?: string;
  paid_invoice_month?: string;
}

/** Conta de teste e acesso direto aos dados dela, sem passar pela tela. */
export class TestAccount {
  constructor(
    readonly id: string,
    readonly email: string,
    readonly password: string,
    private readonly secret: string,
    private readonly client: SupabaseClient,
  ) {}

  static async create(): Promise<TestAccount> {
    const email = `${randomUUID()}@example.com`;
    const password = `Qf-${randomUUID()}`;
    const { user } = must(await admin.auth.admin.createUser({ email, password, email_confirm: true }), 'criar conta');
    const id = user.id;
    must(await admin.from('app_allowed_users').insert({ user_id: id }).select('user_id'), 'liberar conta');
    const client = createClient(API_URL, ANON_KEY, memoryAuth);
    must(await client.auth.signInWithPassword({ email, password }), 'entrar');
    const factor = must(await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'teste' }), 'cadastrar autenticador');
    const secret = factor.totp.secret;
    must(await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: await stableTotp(secret) }), 'confirmar autenticador');
    return new TestAccount(id, email, password, secret, client);
  }

  async storageState() {
    const { session } = must(await this.client.auth.getSession(), 'ler sessão');
    return {
      cookies: [],
      origins: [{ origin: APP_URL, localStorage: [{ name: SESSION_KEY, value: JSON.stringify(session) }] }],
    };
  }

  /** Entra pela tela de login, com senha e código. */
  async signIn(page: Page): Promise<void> {
    await page.getByLabel('E-mail').fill(this.email);
    await page.getByLabel('Senha').fill(this.password);
    await page.getByRole('button', { name: 'Entrar com e-mail' }).click();
    await page.getByLabel('Código do app autenticador').fill(await stableTotp(this.secret));
    await page.getByRole('button', { name: 'Verificar código' }).click();
  }

  /** Insere linhas em nome da conta e devolve como ficaram no banco. */
  seed(table: string, rows: Row[]): Promise<Row[]> {
    return insert(table, rows.map(row => ({ user_id: this.id, ...row })));
  }

  seedTransactions(rows: SeedTransaction[]): Promise<Row[]> {
    return this.seed('transactions', rows.map(row => ({ type: 'saida', category: 'Outros', ...row })));
  }

  /** Cria uma conta bancária e devolve o id. */
  async seedAccount(name: string, type = 'corrente'): Promise<string> {
    const [row] = await this.seed('accounts', [{ name, type }]);
    return row!.id as string;
  }

  async setAiConsent(ai: boolean): Promise<void> {
    must(await admin.from('user_consents').upsert({ user_id: this.id, ai, analytics: false }).select('ai'), 'consentimento');
  }

  async rows(table: string): Promise<Row[]> {
    return must(await admin.from(table).select('*').eq('user_id', this.id), `ler ${table}`) as Row[];
  }

  /** Muda um lançamento direto no banco, como faria outro aparelho. */
  async updateTransaction(description: string, change: Row): Promise<void> {
    must(await admin.from('transactions').update(change).eq('user_id', this.id).eq('description', description).select('id').single(), 'mudar lançamento');
  }

  async deleteRows(table: string): Promise<void> {
    must(await admin.from(table).delete().eq('user_id', this.id).select('user_id'), `limpar ${table}`);
  }

  /** Lançamentos gravados de verdade no banco, sem depender da tela. */
  async countTransactions(): Promise<number> {
    const { count, error } = await admin.from('transactions')
      .select('id', { count: 'exact', head: true }).eq('user_id', this.id).is('deleted_at', null);
    if (error || count === null) throw new Error(`contar lançamentos: ${error?.message ?? 'sem total'}`);
    return count;
  }

  async remove(): Promise<void> {
    await admin.auth.admin.deleteUser(this.id);
  }
}

export const test = base.extend<{ account: TestAccount }>({
  account: [async ({}, use) => {
    const account = await TestAccount.create();
    await use(account);
    await account.remove();
  }, { auto: true }],
  storageState: async ({ account }, use) => { await use(await account.storageState()); },
});

export interface AiRequest {
  op: 'categorize' | 'chat' | 'audit' | 'classify_products';
  prompt?: string;
  financialContext?: { saidas?: number };
}

/**
 * Responde no lugar da função de IA: nenhum teste chama um modelo real.
 * `reply` devolve o texto da resposta, ou null para derrubar o pedido.
 */
export async function mockAi(page: Page, reply: (request: AiRequest) => Promise<string | null> | string | null): Promise<void> {
  await page.route('**/functions/v1/quantum-ai', async (route: Route) => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const text = await reply(route.request().postDataJSON() as AiRequest);
    return text === null ? route.abort() : route.fulfill({ headers, json: { reply: text } });
  });
}

/** Data local AAAA-MM-DD do dia `day` do mês atual, deslocada em `monthOffset` meses. */
export function monthDate(day = 1, monthOffset = 0): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + monthOffset, day).toLocaleDateString('sv-SE');
}
