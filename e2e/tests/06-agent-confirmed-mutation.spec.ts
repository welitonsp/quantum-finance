import { test, expect, type Page } from '@playwright/test';
import { clearEmulatorData, countAgentTransactions, seedAccounts, seedAiConsent, getAnonUser } from '../helpers/emulator';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

/**
 * Fluxo crítico do Agente Financeiro: mutação CONFIRMADA (FASE H).
 *
 * Protege o ciclo validado manualmente nas trilhas #295–#298:
 *   1. comando imperativo de despesa → PROPOSTA (não gravação imediata);
 *   2. cancelar a proposta → nada é gravado;
 *   3. confirmar a proposta → callable `executeAgentAction` grava em
 *      `users/{uid}/transactions` e a UI reflete via onSnapshot;
 *   4. o texto de sucesso só aparece DEPOIS da callable bem-sucedida.
 *
 * Determinístico e sem LLM real: o caminho exercido é a guarda determinística
 * `interpretMutationCommand` (passo 2 de `AIAssistantChat.submitMessage`), atrás da
 * flag `VITE_ENABLE_AGENT_ROUTER=true` (ligada só no webServer do E2E). O classificador
 * Gemini nunca é chamado. App Check fica gated sob o emulador de functions (#295).
 *
 * Verificação de banco: `countAgentTransactions()` consulta o Firestore Emulator
 * (collectionGroup `transactions`) — fonte de verdade direta, sem depender da UI.
 *
 * Requer emuladores auth+firestore+functions (o CI roda via `firebase emulators:exec
 * --only auth,firestore,functions`).
 */

// Comando imperativo determinístico. A guarda extrai descrição "CafeteriaQuantumE2E"
// e valor R$ 42,00 (4200 centavos), sem qualquer LLM.
const EXPENSE_COMMAND = 'registre uma despesa de R$ 42 em CafeteriaQuantumE2E hoje';
const EXPENSE_DESCRIPTION = 'CafeteriaQuantumE2E';
const SUCCESS_TEXT = 'Compra registrada pelo assistente.';
const SHEET_TITLE = 'Registrar compra';

/** Aguarda o app carregar (auth anônimo concluído) e concede o consentimento de IA. */
async function bootApp(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByText('Saldo em Caixa').first())
    .toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);
  // UI mirror do F-01: sem consents/current.ai=true o AiConsentGate substitui o chat.
  await seedAiConsent();
  // Garante que o hook realtime de consentimento leia o documento antes de abrir o chat.
  await page.reload();
  await expect(page.getByText('Saldo em Caixa').first())
    .toBeVisible({ timeout: 20_000 });
  await dismissOnboardingIfPresent(page);
}

/** Abre o chat e envia um comando. */
async function openChatAndSend(page: Page, command: string): Promise<void> {
  await page.getByTestId('ai-chat-fab').click();
  const input = page.getByPlaceholder(/Pergunte sobre seu saldo, gastos, metas/i);
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(command);
  await input.press('Enter');
}

test.describe('Agente — mutação confirmada (propor → confirmar → gravar)', () => {
  test.beforeEach(async () => {
    // Estado determinístico: zera Auth e Firestore do emulador entre testes.
    await clearEmulatorData();
  });

  test('comando de despesa gera proposta e NÃO grava imediatamente', async ({ page }) => {
    await bootApp(page);
    expect(await countAgentTransactions()).toBe(0);

    await openChatAndSend(page, EXPENSE_COMMAND);

    // Proposta aparece como sheet de confirmação humana (não houve escrita).
    const sheet = page.getByRole('dialog', { name: SHEET_TITLE });
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await expect(sheet.getByRole('button', { name: 'Registrar compra' })).toBeVisible();

    // Regressão-guard nº 1: nenhuma transação foi gravada antes da confirmação.
    expect(await countAgentTransactions()).toBe(0);
    // E o texto de sucesso NÃO pode existir antes de confirmar.
    await expect(page.getByText(SUCCESS_TEXT)).toHaveCount(0);
  });

  test('cancelar a proposta descarta e NÃO cria transação', async ({ page }) => {
    await bootApp(page);

    await openChatAndSend(page, EXPENSE_COMMAND);

    const sheet = page.getByRole('dialog', { name: SHEET_TITLE });
    await expect(sheet).toBeVisible({ timeout: 10_000 });

    // Cancelar explicitamente.
    await sheet.getByRole('button', { name: 'Cancelar' }).click();
    await expect(sheet).toBeHidden({ timeout: 5_000 });

    // Regressão-guard nº 2: cancelar não pode gravar nada.
    expect(await countAgentTransactions()).toBe(0);
    await expect(page.getByText(SUCCESS_TEXT)).toHaveCount(0);

    // E a transação não deve aparecer na LISTA de Movimentações.
    // Escopo em <main>: a descrição também aparece nas mensagens do chat (comando +
    // pergunta), que ficam fora do <main> — a verificação de gravação é só a lista.
    await page.getByRole('button', { name: 'Movimentações' }).first().click();
    await expect(page.getByRole('main').getByText(EXPENSE_DESCRIPTION)).toHaveCount(0);
  });

  test('confirmar a proposta cria a transação e a UI reflete', async ({ page }) => {
    await bootApp(page);

    await openChatAndSend(page, EXPENSE_COMMAND);

    const sheet = page.getByRole('dialog', { name: SHEET_TITLE });
    await expect(sheet).toBeVisible({ timeout: 10_000 });

    // Confirmação humana explícita → callable `executeAgentAction`.
    await sheet.getByRole('button', { name: 'Registrar compra' }).click();

    // Regressão-guard nº 4: texto de sucesso só após a callable retornar com sucesso.
    await expect(page.getByText(SUCCESS_TEXT)).toBeVisible({ timeout: 15_000 });

    // Regressão-guard nº 3: exatamente uma transação foi materializada no caminho canônico.
    await expect.poll(async () => countAgentTransactions(), { timeout: 10_000 }).toBe(1);

    // A transação confirmada aparece na LISTA de Movimentações (via onSnapshot).
    // Escopo em <main> para não casar com o eco da descrição nas mensagens do chat.
    await page.getByRole('button', { name: 'Movimentações' }).first().click();
    await expect(page.getByRole('main').getByText(EXPENSE_DESCRIPTION).first())
      .toBeVisible({ timeout: 10_000 });
  });

});

async function seedPartialHistory(page: Page): Promise<void> {
  await clearEmulatorData();
  await bootApp(page);
  const owner = await getAnonUser();
  expect(owner).not.toBeNull();
  if (!owner) throw new Error('Usuário sintético do emulador não encontrado.');
  const root = `projects/${owner.project}/databases/(default)/documents`;
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), 1, 12).toISOString().slice(0, 10);
  const write = (i: number) => ({
    update: {
      name: `${root}/users/${owner.uid}/transactions/historico-ficticio-${i}`,
      fields: {
        description: { stringValue: 'Compra fictícia para paginação' },
        category: { stringValue: 'Outros' },
        type: { stringValue: 'saida' },
        date: { stringValue: date },
        createdAt: { timestampValue: new Date(now.getTime() - i * 1000).toISOString() },
        source: { stringValue: 'manual' },
        schemaVersion: { integerValue: '2' },
        value_cents: { integerValue: '100' },
      },
    },
  });
  for (const [start, end] of [[0, 300], [300, 501]] as const) {
    const res = await page.request.post(`http://127.0.0.1:8080/v1/${root}:commit`, {
      headers: { Authorization: 'Bearer owner' },
      data: { writes: Array.from({ length: end - start }, (_, i) => write(i + start)) },
    });
    expect(res.ok()).toBeTruthy();
  }
}

test('avisa sobre histórico parcial e libera a análise depois de carregar a página restante', async ({ page }) => {
  test.setTimeout(70_000);
  // Pausa a carga automática (só vale com o emulador) para conferir a trava do chat.
  await page.addInitScript(() => window.sessionStorage.setItem('qf:e2e:no-auto-load-history', '1'));
  await seedPartialHistory(page);
  // Nunca permita um modelo real neste teste, mesmo se a proteção regredir.
  const modelRequests: string[] = [];
  await page.route(/\/(chatWithQuantumAI|classifyAgentIntent)(?:\?|$)/, route => {
    modelRequests.push(route.request().url());
    return route.abort();
  });
  await page.getByTestId('ai-chat-fab').click();
  const chat = page.getByRole('dialog', { name: 'Assistente Quantum AI' });
  const notice = chat.getByRole('status').filter({ hasText: /histórico financeiro está incompleto/ });
  await expect(notice).toBeVisible({ timeout: 20_000 });
  const input = chat.getByRole('textbox', { name: 'Mensagem para o assistente' });
  await input.fill('Quanto gastei no mês?');
  await input.press('Enter');
  await expect(chat.getByText(/histórico financeiro está incompleto/)).toHaveCount(2);
  expect(modelRequests).toEqual([]);

  await chat.getByRole('button', { name: 'Carregar mais movimentações' }).click();
  await expect(notice).toHaveCount(0, { timeout: 20_000 });
  await expect(chat.getByRole('button', { name: 'Carregar mais movimentações' })).toHaveCount(0);
  expect(modelRequests).toEqual([]);
});

test('carrega sozinho o histórico restante e manda a pergunta com os 501 lançamentos', async ({ page }) => {
  test.setTimeout(90_000);
  await seedPartialHistory(page);
  // O modelo real nunca é chamado: o pedido é registrado e abortado.
  const chatBodies: string[] = [];
  await page.route(/\/(chatWithQuantumAI|classifyAgentIntent)(?:\?|$)/, route => {
    if (route.request().url().includes('chatWithQuantumAI')) chatBodies.push(route.request().postData() ?? '');
    return route.abort();
  });
  await page.getByTestId('ai-chat-fab').click();
  const chat = page.getByRole('dialog', { name: 'Assistente Quantum AI' });
  const input = chat.getByRole('textbox', { name: 'Mensagem para o assistente' });
  // Sem clicar em "Carregar mais": a página restante chega sozinha e a pergunta
  // passa pela trava com o mês inteiro (501 lançamentos).
  await expect(async () => {
    await expect(input).toBeEnabled();
    await input.fill('Pode analisar meus gastos do mês?');
    await input.press('Enter');
    await expect.poll(() => chatBodies.some(b => b.includes('amostra de 501')), { timeout: 5_000 }).toBe(true);
  }).toPass({ timeout: 45_000 });
  await expect(chat.getByRole('button', { name: 'Carregar mais movimentações' })).toHaveCount(0);
});

// Comando imperativo de RECEITA (caminho determinístico, sem LLM). A guarda extrai
// descrição "FreelancerQuantumE2E" e valor R$ 500,00 (sem âncora R$, número puro).
const INCOME_COMMAND = 'recebi 500 de FreelancerQuantumE2E hoje';
const INCOME_DESCRIPTION = 'FreelancerQuantumE2E';
const INCOME_SUCCESS_TEXT = 'Receita registrada pelo assistente.';
const INCOME_SHEET_TITLE = 'Registrar receita';

test.describe('Agente — mutação confirmada de RECEITA (propor → confirmar → gravar)', () => {
  test.beforeEach(async () => {
    await clearEmulatorData();
  });

  test('comando de receita gera proposta e NÃO grava imediatamente', async ({ page }) => {
    await bootApp(page);
    expect(await countAgentTransactions()).toBe(0);

    await openChatAndSend(page, INCOME_COMMAND);

    const sheet = page.getByRole('dialog', { name: INCOME_SHEET_TITLE });
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await expect(sheet.getByRole('button', { name: 'Registrar receita' })).toBeVisible();

    // Sem gravação antes de confirmar; sem texto de sucesso.
    expect(await countAgentTransactions()).toBe(0);
    await expect(page.getByText(INCOME_SUCCESS_TEXT)).toHaveCount(0);
  });

  test('cancelar a proposta de receita descarta e NÃO cria transação', async ({ page }) => {
    await bootApp(page);

    await openChatAndSend(page, INCOME_COMMAND);

    const sheet = page.getByRole('dialog', { name: INCOME_SHEET_TITLE });
    await expect(sheet).toBeVisible({ timeout: 10_000 });

    await sheet.getByRole('button', { name: 'Cancelar' }).click();
    await expect(sheet).toBeHidden({ timeout: 5_000 });

    expect(await countAgentTransactions()).toBe(0);
    await expect(page.getByText(INCOME_SUCCESS_TEXT)).toHaveCount(0);

    await page.getByRole('button', { name: 'Movimentações' }).first().click();
    await expect(page.getByRole('main').getByText(INCOME_DESCRIPTION)).toHaveCount(0);
  });

  test('confirmar a proposta de receita cria a transação e a UI reflete', async ({ page }) => {
    await bootApp(page);

    await openChatAndSend(page, INCOME_COMMAND);

    const sheet = page.getByRole('dialog', { name: INCOME_SHEET_TITLE });
    await expect(sheet).toBeVisible({ timeout: 10_000 });

    await sheet.getByRole('button', { name: 'Registrar receita' }).click();

    // Texto de sucesso só após a callable retornar com sucesso.
    await expect(page.getByText(INCOME_SUCCESS_TEXT)).toBeVisible({ timeout: 15_000 });

    // Exatamente uma transação (de receita) materializada.
    await expect.poll(async () => countAgentTransactions(), { timeout: 10_000 }).toBe(1);

    // A receita aparece na lista de Movimentações (via onSnapshot).
    await page.getByRole('button', { name: 'Movimentações' }).first().click();
    await expect(page.getByRole('main').getByText(INCOME_DESCRIPTION).first())
      .toBeVisible({ timeout: 10_000 });
  });
});

// Comando imperativo de TRANSFERÊNCIA entre contas próprias (caminho determinístico,
// sem LLM). A guarda resolve "Poupança"/"Corrente" → IDs reais via a lista de contas,
// que é seedada no emulador (o executor server valida que ambas existem).
const TRANSFER_COMMAND = 'transfere 500 da Poupança para a Corrente';
const TRANSFER_SHEET_TITLE = 'Registrar transferência';
const TRANSFER_SUCCESS_TEXT = 'Transferência registrada pelo assistente.';

test.describe('Agente — transferência confirmada (propor → confirmar → gravar)', () => {
  test.beforeEach(async () => {
    await clearEmulatorData();
  });

  /**
   * Boota o app e seeda 2 contas. Navega para Movimentações → aba "Contas" (consolidação
   * F-12 PR-C1) e aguarda os nomes para garantir
   * que o `onSnapshot` de `useAccounts` já populou o estado do React (a guarda de
   * transferência depende da lista de contas estar disponível ao chat) — sem reload,
   * preservando a sessão/uid anônimo do seed.
   */
  async function bootWithAccounts(page: Page): Promise<void> {
    await bootApp(page);
    await seedAccounts([
      { id: 'acc-poupanca-e2e', name: 'Poupança', type: 'poupanca' },
      { id: 'acc-corrente-e2e', name: 'Corrente', type: 'corrente' },
    ]);
    await page.getByRole('button', { name: 'Movimentações' }).first().click();
    await page.getByRole('tab', { name: 'Contas' }).first().click();
    await expect(page.getByRole('main').getByText('Poupança').first())
      .toBeVisible({ timeout: 10_000 });
  }

  test('comando de transferência gera proposta (com nomes) e NÃO grava', async ({ page }) => {
    await bootWithAccounts(page);
    expect(await countAgentTransactions()).toBe(0);

    await openChatAndSend(page, TRANSFER_COMMAND);

    const sheet = page.getByRole('dialog', { name: TRANSFER_SHEET_TITLE });
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await expect(sheet.getByRole('button', { name: 'Transferir' })).toBeVisible();
    // Display hints: a sheet mostra os NOMES das contas (não os IDs crus).
    await expect(sheet.getByText('acc-poupanca-e2e')).toHaveCount(0);

    // Sem gravação antes de confirmar; sem texto de sucesso.
    expect(await countAgentTransactions()).toBe(0);
    await expect(page.getByText(TRANSFER_SUCCESS_TEXT)).toHaveCount(0);
  });

  test('cancelar a transferência descarta e NÃO cria transação', async ({ page }) => {
    await bootWithAccounts(page);

    await openChatAndSend(page, TRANSFER_COMMAND);

    const sheet = page.getByRole('dialog', { name: TRANSFER_SHEET_TITLE });
    await expect(sheet).toBeVisible({ timeout: 10_000 });

    await sheet.getByRole('button', { name: 'Cancelar' }).click();
    await expect(sheet).toBeHidden({ timeout: 5_000 });

    expect(await countAgentTransactions()).toBe(0);
    await expect(page.getByText(TRANSFER_SUCCESS_TEXT)).toHaveCount(0);
  });

  test('confirmar a transferência cria exatamente 1 transação', async ({ page }) => {
    await bootWithAccounts(page);

    await openChatAndSend(page, TRANSFER_COMMAND);

    const sheet = page.getByRole('dialog', { name: TRANSFER_SHEET_TITLE });
    await expect(sheet).toBeVisible({ timeout: 10_000 });

    await sheet.getByRole('button', { name: 'Transferir' }).click();

    // Texto de sucesso só após a callable `executeAgentAction` retornar com sucesso.
    await expect(page.getByText(TRANSFER_SUCCESS_TEXT)).toBeVisible({ timeout: 15_000 });

    // Exatamente uma transação (de transferência) materializada no caminho canônico.
    await expect.poll(async () => countAgentTransactions(), { timeout: 10_000 }).toBe(1);
  });
});
