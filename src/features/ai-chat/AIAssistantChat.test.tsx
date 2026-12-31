import React from 'react';
import type { Transaction } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';

// ── Mocks ────────────────────────────────────────────────────────────────────────
// framer-motion: passthrough (AnimatePresence não completa `exit` em jsdom).
vi.mock('framer-motion', () => {
  const SKIP = new Set([
    'initial', 'animate', 'exit', 'transition', 'whileHover', 'whileTap',
    'whileInView', 'variants', 'layout', 'layoutId', 'drag',
  ]);
  const make = (Tag: string) =>
    React.forwardRef<HTMLElement, Record<string, unknown>>((props, ref) => {
      const dom: Record<string, unknown> = { ref };
      for (const k of Object.keys(props)) {
        if (k === 'children' || SKIP.has(k)) continue;
        dom[k] = props[k];
      }
      return React.createElement(Tag, dom, props['children'] as React.ReactNode);
    });
  return {
    AnimatePresence: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    motion: new Proxy({} as Record<string, unknown>, { get: (_t, tag) => make(String(tag)) }),
  };
});

// Hooks/serviços que tocam firebase ou o LLM são isolados via vi.hoisted.
const h = vi.hoisted(() => ({
  payrollMock: vi.fn(),
  classifyMock: vi.fn(),
  adviceMock: vi.fn(),
  runActionMock: vi.fn(),
  resetAgentMock: vi.fn(),
}));

vi.mock('../ai-agent/geminiIntentClassifier', () => ({
  geminiIntentClassifier: (input: unknown) => h.classifyMock(input),
}));

vi.mock('./GeminiService', () => ({
  GeminiService: { getFinancialAdvice: (...args: unknown[]) => h.adviceMock(...args) },
}));

vi.mock('../../hooks/useAgentAction', () => ({
  useAgentAction: () => ({
    status: 'idle',
    error: null,
    result: null,
    runAction: h.runActionMock,
    reset: h.resetAgentMock,
  }),
}));

vi.mock('../remuneracao/payrollSaveEnabled', () => ({ PAYROLL_SAVE_ENABLED: true }));
vi.mock('../remuneracao/payrollChat', async original => ({
  ...await original<typeof import('../remuneracao/payrollChat')>(),
  payrollChatAnswer: (...args: unknown[]) => h.payrollMock(...args),
}));

import { AIAssistantChat } from './AIAssistantChat';
import { preserveLineBreaks } from './ChatMarkdown';
import { ConversationMemory } from './ConversationMemory';

function renderChat(coverage: React.ComponentProps<typeof AIAssistantChat>['historyCoverage'] = 'complete') {
  return render(
    <AIAssistantChat uid="u1" transactions={[]} balances={null} historyCoverage={coverage} isOpen onClose={() => {}} />,
  );
}

function sendMessage(container: HTMLElement, text: string) {
  const input = screen.getByPlaceholderText(/Pergunte sobre seu saldo, gastos, metas/i) as HTMLInputElement;
  fireEvent.change(input, { target: { value: text } });
  const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement;
  fireEvent.click(submit);
}

beforeEach(() => {
  // jsdom não implementa scrollIntoView (usado no auto-scroll do chat).
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  sessionStorage.clear();
  h.classifyMock.mockReset();
  h.adviceMock.mockReset().mockResolvedValue('resposta do chat');
  h.runActionMock.mockReset().mockResolvedValue({ id: 'tx1', decisionId: null });
  h.resetAgentMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('AIAssistantChat — cobertura de histórico', () => {
  it.each([
    ['partial', /histórico financeiro está incompleto/],
    ['filtered', /histórico financeiro está filtrado/],
    ['loading', /histórico financeiro ainda está carregando/],
    ['unavailable', /histórico financeiro está indisponível/],
  ] as const)('não chama IA com histórico %s', (coverage, notice) => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const { container } = renderChat(coverage);
    expect(screen.getByRole('status')).toHaveTextContent(notice);
    sendMessage(container, 'Quanto gastei no mês?');
    expect(screen.getAllByText(notice)).toHaveLength(2);
    expect(h.classifyMock).not.toHaveBeenCalled();
    expect(h.adviceMock).not.toHaveBeenCalled();
  });

  it('libera a análise quando termina de carregar o histórico', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    const { container, rerender } = renderChat('partial');
    sendMessage(container, 'Quanto gastei no mês?');
    expect(h.adviceMock).not.toHaveBeenCalled();
    rerender(<AIAssistantChat uid="u1" transactions={[]} balances={null} historyCoverage="complete"
      isOpen onClose={() => {}} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    sendMessage(container, 'Quanto gastei no mês?');
    expect(await screen.findByText('resposta do chat')).toBeVisible();
    expect(h.adviceMock).toHaveBeenCalledTimes(1);
  });

  it('mantém o comando explícito pendente de confirmação mesmo com histórico parcial', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const { container } = renderChat('partial');
    sendMessage(container, 'Registre uma despesa de 35 reais no mercado hoje.');
    expect(await screen.findByRole('dialog', { name: 'Registrar compra' })).toBeVisible();
    expect(h.runActionMock).not.toHaveBeenCalled();
    expect(h.adviceMock).not.toHaveBeenCalled();
  });

  it('envia mês selecionado e identifica quando os detalhes do contexto são uma amostra', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    const transactions = Array.from({ length: 51 }, (_, n) => ({
      id: String(n), date: '2026-10-01', type: 'saida', description: 'Despesa sintética', value_cents: 100,
    })) as Transaction[];
    const { container } = render(
      <AIAssistantChat uid="u1" transactions={transactions} balances={null} historyCoverage="complete"
        period={{ month: 10, year: 2026 }} isOpen onClose={() => {}} />,
    );
    sendMessage(container, 'Quanto gastei no mês?');
    expect(await screen.findByText(/Detalhes baseados em até 50 lançamentos/)).toBeVisible();
    const [prompt, payload] = h.adviceMock.mock.calls[0]!;
    expect(prompt).toContain('10/2026');
    expect(prompt).toContain('50 linhas são uma amostra de 51');
    expect(payload).toMatchObject({ currentMonth: 10, currentYear: 2026 });
    expect(payload.transactions).toHaveLength(50);
  });
});

describe('AIAssistantChat — saldo livre local', () => {
  const power = {
    saldoCents: 100000 as Centavos, pendingCommitmentsCents: 20000 as Centavos,
    cardInvoiceCents: 15000 as Centavos, availableCents: 65000 as Centavos, zone: 'safe' as const,
  };

  it('explica a composição local sem chamar IA ou guardar valores na memória enviada', () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const { container } = render(<AIAssistantChat uid="spending-user" transactions={[]} balances={null}
      historyCoverage="complete" spendingPower={power} isOpen onClose={() => {}} />);
    sendMessage(container, 'Quanto posso gastar hoje?');
    expect(screen.getByText(/Estimativa disponível hoje:.*650,00/)).toBeInTheDocument();
    expect(screen.getByText(/Saldo de referência:.*1.000,00/)).toBeInTheDocument();
    expect(screen.getByText(/Despesas fixas descontadas:.*200,00/)).toBeInTheDocument();
    expect(screen.getByText(/Fatura descontada:.*150,00/)).toBeInTheDocument();
    expect(h.classifyMock).not.toHaveBeenCalled();
    expect(h.adviceMock).not.toHaveBeenCalled();
    expect(JSON.stringify(new ConversationMemory('spending-user').getHistory())).not.toContain('650,00');
  });

  it('não confirma compra específica nem trata projeção futura como saldo livre', () => {
    const { container } = render(<AIAssistantChat uid="spending-user" transactions={[]} balances={null}
      historyCoverage="complete" spendingPower={power} isOpen onClose={() => {}} />);
    sendMessage(container, 'Posso gastar R$ 500 numa compra?');
    expect(screen.getByText(/Não posso confirmar uma compra, parcela ou dívida específica/)).toBeInTheDocument();
    sendMessage(container, 'E amanhã?');
    expect(screen.getByText(/não para uma data futura/)).toBeInTheDocument();
    expect(screen.queryByText(/650,00/)).not.toBeInTheDocument();
    expect(new ConversationMemory('spending-user').getHistory()).toEqual([]);
    expect(h.classifyMock).not.toHaveBeenCalled();
    expect(h.adviceMock).not.toHaveBeenCalled();
  });

  it('retira estimativa anterior da tela se a fonte deixa de estar pronta', () => {
    const { container, rerender } = render(<AIAssistantChat uid="spending-user" transactions={[]} balances={null}
      historyCoverage="complete" spendingPower={power} isOpen onClose={() => {}} />);
    sendMessage(container, 'Posso gastar hoje?');
    expect(screen.getByText(/Estimativa disponível hoje:.*650,00/)).toBeInTheDocument();
    rerender(<AIAssistantChat uid="spending-user" transactions={[]} balances={null}
      historyCoverage="partial" spendingPower={null} isOpen onClose={() => {}} />);
    expect(screen.queryByText(/650,00/)).not.toBeInTheDocument();
    expect(new ConversationMemory('spending-user').getHistory()).toEqual([]);
  });

  it('não mantém a pergunta ou resposta no titular seguinte nem após fechar o chat', () => {
    const { container, rerender } = render(<AIAssistantChat uid="titular-a" transactions={[]} balances={null}
      historyCoverage="complete" spendingPower={power} isOpen onClose={() => {}} />);
    sendMessage(container, 'Posso gastar hoje?');
    expect(screen.getByText(/650,00/)).toBeInTheDocument();
    rerender(<AIAssistantChat uid="titular-b" transactions={[]} balances={null}
      historyCoverage="complete" spendingPower={null} isOpen onClose={() => {}} />);
    expect(screen.queryByText(/650,00/)).not.toBeInTheDocument();
    expect(screen.queryByText('Posso gastar hoje?')).not.toBeInTheDocument();
    expect(new ConversationMemory('titular-a').getHistory()).toEqual([]);
    expect(new ConversationMemory('titular-b').getHistory()).toEqual([]);
    rerender(<AIAssistantChat uid="titular-b" transactions={[]} balances={null}
      historyCoverage="complete" spendingPower={power} isOpen onClose={() => {}} />);
    sendMessage(container, 'Posso gastar hoje?');
    rerender(<AIAssistantChat uid="titular-b" transactions={[]} balances={null}
      historyCoverage="complete" spendingPower={power} isOpen={false} onClose={() => {}} />);
    expect(screen.queryByText(/650,00/)).not.toBeInTheDocument();
    expect(new ConversationMemory('titular-b').getHistory()).toEqual([]);
  });

  it('pergunta histórica de gasto não é confundida com saldo disponível após consulta local', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    const { container } = render(<AIAssistantChat uid="spending-user" transactions={[]} balances={null}
      historyCoverage="complete" spendingPower={power} isOpen onClose={() => {}} />);
    sendMessage(container, 'Quanto posso gastar hoje?');
    sendMessage(container, 'Quanto gastei no mês?');
    expect(await screen.findByText('resposta do chat')).toBeVisible();
    expect(h.adviceMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(h.adviceMock.mock.calls)).not.toContain('650,00');
    expect(JSON.stringify(h.adviceMock.mock.calls)).not.toContain('Quanto posso gastar hoje?');
  });

  it.each(['partial', 'loading', 'filtered', 'unavailable'] as const)('não exibe valor quando histórico %s', coverage => {
    const { container } = render(<AIAssistantChat uid="u1" transactions={[]} balances={null} historyCoverage={coverage}
      spendingPower={power} isOpen onClose={() => {}} />);
    sendMessage(container, 'Posso gastar hoje?');
    expect(screen.getByText(/Não foi possível confirmar quanto você pode gastar hoje/)).toBeInTheDocument();
    expect(screen.queryByText(/650,00/)).not.toBeInTheDocument();
    expect(h.adviceMock).not.toHaveBeenCalled();
    expect(h.classifyMock).not.toHaveBeenCalled();
  });

  it('não deduz valor de um saldo quando compromissos ou fatura não estão confirmados', () => {
    const { container } = renderChat();
    sendMessage(container, 'Posso gastar?');
    expect(screen.getByText(/Não foi possível confirmar quanto você pode gastar hoje/)).toBeInTheDocument();
    expect(h.adviceMock).not.toHaveBeenCalled();
  });
});

describe('AIAssistantChat — respostas atrasadas', () => {
  const chat = (uid: string, month: number) => (
    <AIAssistantChat uid={uid} transactions={[]} balances={null} historyCoverage="complete"
      period={{ month, year: 2026 }} isOpen onClose={() => {}} />
  );

  it('trocar de mês libera nova pergunta e não exibe nem guarda a resposta anterior', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    let finish!: (answer: string) => void;
    h.adviceMock.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
    const { container, rerender } = render(chat('conta-ficticia-a', 10));
    sendMessage(container, 'Quanto gastei em outubro?');
    expect(h.adviceMock).toHaveBeenCalledTimes(1);
    rerender(chat('conta-ficticia-a', 11));
    sendMessage(container, 'Quanto gastei em novembro?');
    expect(await screen.findByText('resposta do chat')).toBeVisible();
    expect(h.adviceMock.mock.calls[1]?.[1]).toMatchObject({ currentMonth: 11 });
    await act(async () => finish('resposta antiga - outubro'));
    expect(screen.queryByText('resposta antiga - outubro')).not.toBeInTheDocument();
    expect(new ConversationMemory('conta-ficticia-a').getHistory().map(turn => turn.content))
      .not.toContain('resposta antiga - outubro');
  });

  it.each([false, true])('não recria histórico após logout (desmontou: %s)', async unmountFirst => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    let finish!: (answer: string) => void;
    h.adviceMock.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
    const { container, unmount } = render(chat('conta-ficticia-a', 10));
    sendMessage(container, 'Quanto gastei em outubro?');
    ConversationMemory.purgeAll();
    if (unmountFirst) {
      unmount();
      render(chat('conta-ficticia-b', 11));
    }
    await act(async () => finish('resposta de sessão encerrada'));
    expect(screen.queryByText('resposta de sessão encerrada')).not.toBeInTheDocument();
    expect(new ConversationMemory('conta-ficticia-a').getHistory()).toEqual([]);
    expect(new ConversationMemory('conta-ficticia-b').getHistory()).toEqual([]);
  });

  it('não passa dados financeiros ao chat após o classificador de um recorte antigo', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    let classify!: (intent: unknown) => void;
    h.classifyMock.mockImplementationOnce(() => new Promise(resolve => { classify = resolve; }));
    const { container, rerender } = render(chat('conta-ficticia-a', 10));
    sendMessage(container, 'Qual o meu saldo?');
    expect(h.classifyMock).toHaveBeenCalledTimes(1);
    rerender(chat('conta-ficticia-a', 11));
    await act(async () => classify({ intent: 'unknown', confidence: 0 }));
    expect(h.adviceMock).not.toHaveBeenCalled();
  });
});

describe('AIAssistantChat — intent router wiring', () => {
  it('consulta quanto recebi sem sugerir registro nem usar o classificador de ações', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const { container } = renderChat();
    sendMessage(container, 'Quanto recebi este mês?');
    expect(await screen.findByText('resposta do chat')).toBeVisible();
    expect(h.adviceMock).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Quanto recebi'), expect.any(Object));
    expect(h.classifyMock).not.toHaveBeenCalled();
    expect(h.runActionMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: /Registrar receita/i })).not.toBeInTheDocument();
  });

  it('não consulta a renda quando o histórico está incompleto', () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const { container } = renderChat('partial');
    sendMessage(container, 'Quanto recebi este mês?');
    expect(screen.getAllByText(/histórico financeiro está incompleto/)).toHaveLength(2);
    expect(h.adviceMock).not.toHaveBeenCalled();
    expect(h.classifyMock).not.toHaveBeenCalled();
  });

  it('flag OFF: não classifica e segue no chat normal', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    const { container } = renderChat();
    sendMessage(container, 'posso comprar um notebook de 4 mil?');

    await waitFor(() => expect(h.adviceMock).toHaveBeenCalled());
    expect(h.classifyMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ })).toBeNull();
  });

  it('flag ON + proposta: abre o sheet de confirmação (sem chamar advice)', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    h.classifyMock.mockResolvedValue({
      intent: 'simulate_purchase',
      slots: { description: 'Notebook', amountCents: 400000, category: 'Eletrônicos' },
      confidence: 0.9,
    });
    const { container } = renderChat();
    sendMessage(container, 'comprar um notebook de 4000');

    const dialog = await screen.findByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ });
    expect(within(dialog).getByRole('heading', { name: 'Registrar compra' })).toBeTruthy();
    expect(within(dialog).getAllByText(/4\.000,00/).length).toBeGreaterThan(0);
    expect(h.adviceMock).not.toHaveBeenCalled();
  });

  it('flag ON + need_more_info: pede o slot faltante e não abre sheet', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    h.classifyMock.mockResolvedValue({
      intent: 'simulate_purchase',
      slots: { description: 'Notebook' }, // falta amountCents
      confidence: 0.9,
    });
    const { container } = renderChat();
    sendMessage(container, 'quero comprar um notebook');

    await waitFor(() => expect(screen.getByText(/preciso saber o valor/i)).toBeTruthy());
    expect(screen.queryByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ })).toBeNull();
    expect(h.adviceMock).not.toHaveBeenCalled();
  });

  it('flag ON + baixa confiança: degrada para o chat normal', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    h.classifyMock.mockResolvedValue({ intent: 'get_balances', slots: {}, confidence: 0.2 });
    const { container } = renderChat();
    sendMessage(container, 'sei lá');

    await waitFor(() => expect(h.adviceMock).toHaveBeenCalled());
    expect(screen.queryByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ })).toBeNull();
  });

  it('confirmar a proposta dispara runAction e registra a confirmação no chat', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    h.classifyMock.mockResolvedValue({
      intent: 'simulate_purchase',
      slots: { description: 'Notebook', amountCents: 400000 },
      confidence: 0.95,
    });
    const { container } = renderChat();
    sendMessage(container, 'comprar notebook 4000');

    const dialog = await screen.findByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar compra' }));

    await waitFor(() => expect(h.runActionMock).toHaveBeenCalledTimes(1));
    const [proposalArg, ctxArg] = h.runActionMock.mock.calls[0]!;
    expect(proposalArg.kind).toBe('register_purchase');
    expect(ctxArg.intent).toBe('simulate_purchase');
    await waitFor(() => expect(screen.getByText('Compra registrada pelo assistente.')).toBeTruthy());
  });
});

describe('AIAssistantChat — confirmação determinística de mutação (flag ON)', () => {
  it('comando "registre despesa" PROPÕE e não executa nem cai no chat freeform', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const { container } = renderChat();
    sendMessage(container, 'Registre uma despesa de 35 reais no mercado hoje.');

    const dialog = await screen.findByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ });
    expect(within(dialog).getByRole('heading', { name: 'Registrar compra' })).toBeTruthy();
    // A pergunta aparece no chat e também dentro do sheet de confirmação.
    expect(
      screen.getAllByText(/Detectei uma despesa de R\$\s?35,00 em Mercado para hoje/).length,
    ).toBeGreaterThan(0);
    // Determinístico: nem LLM, nem chat freeform, nem escrita.
    expect(h.classifyMock).not.toHaveBeenCalled();
    expect(h.adviceMock).not.toHaveBeenCalled();
    expect(h.runActionMock).not.toHaveBeenCalled();
  });

  it('responder "confirmar" por texto executa a ação', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const { container } = renderChat();
    sendMessage(container, 'Registre uma despesa de 35 reais no mercado hoje.');
    await screen.findByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ });

    sendMessage(container, 'confirmar');
    await waitFor(() => expect(h.runActionMock).toHaveBeenCalledTimes(1));
    const [proposalArg, ctxArg] = h.runActionMock.mock.calls[0]!;
    expect(proposalArg.kind).toBe('register_purchase');
    expect(proposalArg.status).toBe('pending'); // o hook é quem sela como confirmed
    expect(ctxArg.intent).toBe('simulate_purchase');
  });

  it('responder "cancelar" por texto descarta sem executar', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const { container } = renderChat();
    sendMessage(container, 'Registre uma despesa de 35 reais no mercado hoje.');
    await screen.findByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ });

    sendMessage(container, 'cancelar');
    await waitFor(() => expect(screen.getByText('Ok, cancelei. Nada foi registrado.')).toBeTruthy());
    expect(h.runActionMock).not.toHaveBeenCalled();
  });

  it('comando de RECEITA gera proposta confirmável (sem execução, sem chat freeform)', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const { container } = renderChat();
    sendMessage(container, 'Registre uma receita de 1000 de salário hoje.');

    // Mesma cadeia segura da despesa: abre a sheet de confirmação, nada executa ainda.
    await screen.findByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ });
    expect(h.runActionMock).not.toHaveBeenCalled();
    expect(h.adviceMock).not.toHaveBeenCalled();

    sendMessage(container, 'confirmar');
    await waitFor(() => expect(h.runActionMock).toHaveBeenCalledTimes(1));
    const [proposalArg, ctxArg] = h.runActionMock.mock.calls[0]!;
    expect(proposalArg.kind).toBe('register_income');
    expect(proposalArg.status).toBe('pending'); // o hook é quem sela como confirmed
    expect(ctxArg.intent).toBe('register_income_proposal');
  });

  it('chama onActionExecuted após a execução confirmada', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const onExec = vi.fn();
    const { container } = render(
      <AIAssistantChat
        historyCoverage="complete"
        uid="u1"
        transactions={[]}
        balances={null}
        isOpen
        onClose={() => {}}
        onActionExecuted={onExec}
      />,
    );
    sendMessage(container, 'Registre uma despesa de 35 reais no mercado hoje.');
    const dialog = await screen.findByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar compra' }));

    await waitFor(() => expect(onExec).toHaveBeenCalledWith({ id: 'tx1', decisionId: null }));
  });

  it('NÃO afirma "registrada" quando a callable falha', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    h.runActionMock.mockRejectedValueOnce({ code: 'internal', message: 'falha' });
    const { container } = renderChat();
    sendMessage(container, 'Registre uma despesa de 35 reais no mercado hoje.');
    const dialog = await screen.findByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar compra' }));

    await waitFor(() => expect(h.runActionMock).toHaveBeenCalled());
    expect(screen.queryByText('Compra registrada pelo assistente.')).toBeNull();
  });

  it('comando de TRANSFERÊNCIA resolve contas e propõe (nomes na sheet, sem executar)', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'true');
    const accounts = [
      { id: 'acc-poup', name: 'Poupança' },
      { id: 'acc-corr', name: 'Conta Corrente' },
    ];
    const { container } = render(
      <AIAssistantChat
        historyCoverage="complete"
        uid="u1"
        transactions={[]}
        balances={null}
        accounts={accounts}
        isOpen
        onClose={() => {}}
      />,
    );
    sendMessage(container, 'transfere 500 da poupança para a corrente');

    const dialog = await screen.findByRole('dialog', { name: /^(Registrar |Contribuir |Criar )/ });
    expect(within(dialog).getByRole('heading', { name: 'Registrar transferência' })).toBeTruthy();
    // Display hints: a sheet mostra os NOMES das contas, nunca os IDs crus.
    expect(within(dialog).getAllByText('Poupança').length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('Conta Corrente').length).toBeGreaterThan(0);
    expect(within(dialog).queryByText('acc-poup')).toBeNull();
    expect(within(dialog).queryByText('acc-corr')).toBeNull();
    expect(h.classifyMock).not.toHaveBeenCalled();
    expect(h.adviceMock).not.toHaveBeenCalled();
    expect(h.runActionMock).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(h.runActionMock).toHaveBeenCalledTimes(1));
    const [proposalArg, ctxArg] = h.runActionMock.mock.calls[0]!;
    expect(proposalArg.kind).toBe('register_transfer');
    expect(proposalArg.payload.fromAccountId).toBe('acc-poup');
    expect(proposalArg.payload.toAccountId).toBe('acc-corr');
    expect(ctxArg.intent).toBe('register_transfer_proposal');
  });
});

describe('AIAssistantChat — renderização Markdown das respostas da IA', () => {
  it('renderiza **negrito** como <strong> e listas como <ul>/<li>', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    h.adviceMock.mockResolvedValue('Seu saldo está **positivo**.\n\n- item um\n- item dois');
    const { container } = renderChat();
    sendMessage(container, 'como estou?');

    const strong = await screen.findByText('positivo');
    expect(strong.tagName).toBe('STRONG');
    expect(screen.queryByText(/\*\*positivo\*\*/)).toBeNull();
    const item = screen.getByText('item um');
    expect(item.tagName).toBe('LI');
    expect(item.closest('ul')).not.toBeNull();
  });

  it('não injeta HTML cru (script/img) vindo da resposta', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    h.adviceMock.mockResolvedValue(
      'antes <script>window.__pwned = true</script> <img src="x" onerror="alert(1)"> <b>html</b> depois',
    );
    const { container } = renderChat();
    sendMessage(container, 'teste');

    await screen.findByText(/antes/);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect((window as unknown as Record<string, unknown>).__pwned).toBeUndefined();
  });

  it('links NÃO são clicáveis: mostram texto + URL como texto puro', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    h.adviceMock.mockResolvedValue(
      '[clique aqui](https://evil.example/?d=saldo) e <https://example.com> e [mal](javascript:alert(1))',
    );
    const { container } = renderChat();
    sendMessage(container, 'links');

    await screen.findByText('clique aqui');
    expect(container.querySelector('a')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    // URL exibida em texto, entre parênteses, ao lado do rótulo.
    expect(screen.getByText('(https://evil.example/?d=saldo)', { exact: false })).toBeTruthy();
    // Autolink: URL == texto → não duplica.
    expect(container.textContent).not.toContain('(https://example.com)');
    expect(screen.getByText('https://example.com')).toBeTruthy();
    // javascript: neutralizado pelo urlTransform → só o rótulo.
    expect(container.textContent).not.toMatch(/javascript:/i);
    expect(screen.getByText('mal')).toBeTruthy();
  });

  it('quebras de linha simples viram <br> (linhas não se fundem)', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    h.adviceMock.mockResolvedValue('🔴 Alerta: gasto alto\n🟢 OK: saldo positivo');
    const { container } = renderChat();
    sendMessage(container, 'resumo');

    const first = await screen.findByText(/Alerta: gasto alto/);
    const p = first.closest('p') as HTMLElement;
    expect(p.querySelector('br')).not.toBeNull();
    expect(p.textContent).toContain('OK: saldo positivo');
  });

  it('lista com linhas consecutivas continua renderizando ul/li', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    h.adviceMock.mockResolvedValue('Resumo:\n- primeiro\n- segundo\n- terceiro');
    const { container } = renderChat();
    sendMessage(container, 'lista');

    const li = await screen.findByText('primeiro');
    expect(li.tagName).toBe('LI');
    expect(container.querySelectorAll('ul > li')).toHaveLength(3);
  });

  it('bloco de código cercado é preservado sem hard breaks', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    h.adviceMock.mockResolvedValue('Veja:\n```\nlinha 1\nlinha 2\n```');
    const { container } = renderChat();
    sendMessage(container, 'code');

    await waitFor(() => expect(container.querySelector('pre code')).not.toBeNull());
    expect(container.querySelector('pre code')?.textContent).toBe('linha 1\nlinha 2\n');
  });
  it('mensagem do usuário permanece texto literal (sem Markdown)', async () => {
    vi.stubEnv('VITE_ENABLE_AGENT_ROUTER', 'false');
    const { container } = renderChat();
    sendMessage(container, 'quanto gastei com **lazer**?');

    expect(await screen.findByText('quanto gastei com **lazer**?')).toBeTruthy();
    await waitFor(() => expect(h.adviceMock).toHaveBeenCalled());
    expect(container.querySelector('strong')).toBeNull();
  });
});

describe('preserveLineBreaks (pré-processador puro)', () => {
  it('adiciona hard break entre linhas consecutivas não vazias', () => {
    expect(preserveLineBreaks('a\nb\nc')).toBe('a  \nb  \nc');
  });

  it('não toca em linhas em branco (parágrafos)', () => {
    expect(preserveLineBreaks('a\n\nb')).toBe('a\n\nb');
  });

  it('mantém blocos cercados (``` e ~~~) inalterados', () => {
    const fenced = 'x\n```ts\nconst a = 1;\nconst b = 2;\n```\ny\n~~~\nk\nz\n~~~';
    expect(preserveLineBreaks(fenced)).toBe('x  \n```ts\nconst a = 1;\nconst b = 2;\n```\ny  \n~~~\nk\nz\n~~~');
  });

  it('não duplica hard break já existente', () => {
    expect(preserveLineBreaks('a  \nb')).toBe('a  \nb');
    expect(preserveLineBreaks('a\\\nb')).toBe('a\\\nb');
  });
});

describe('AIAssistantChat — perguntas sobre contracheque ficam no aparelho', () => {
  it('responde pela folha salva sem chamar a IA nem guardar na memória', async () => {
    h.payrollMock.mockReset().mockResolvedValue('Líquido fictício de 12/2030');
    const { container } = renderChat('partial');
    sendMessage(container, 'Por que meu salário caiu?');
    expect(await screen.findByText('Líquido fictício de 12/2030')).toBeInTheDocument();
    expect(h.payrollMock).toHaveBeenCalledWith('u1', 'Por que meu salário caiu?');
    expect(h.adviceMock).not.toHaveBeenCalled();
    expect(h.classifyMock).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/salário caiu|Líquido fictício/);
  });
});

it('cruza saldo e simulação na conversa sem enviar a pergunta nem propor lançamento', async () => {
  vi.stubEnv('VITE_ENABLE_AGENT_ROUTER','true');
  const power = { saldoCents:100000 as Centavos, pendingCommitmentsCents:20000 as Centavos, cardInvoiceCents:15000 as Centavos, availableCents:65000 as Centavos };
  const context = { today:'2026-12-15',transactions:[],accounts:[],tasks:[],cards:[],debts:[],assetsCents:null,invoices:null,cash:null };
  const props = { uid:'test-local',transactions:[],balances:null,spendingPower:power,decisionContext:context,isOpen:true,onClose:vi.fn() };
  const { container,rerender } = render(<AIAssistantChat {...props} historyCoverage="complete" />);
  sendMessage(container,'Posso comprar por R$ 500 à vista?');
  expect(await screen.findByText(/sobrariam.*150,00/, {}, { timeout: 4000 })).toBeVisible();
  sendMessage(container,'E se eu parcelar em 6x?');
  expect(await screen.findByText(/Não há cartão ativo/)).toBeVisible();
  rerender(<AIAssistantChat {...props} historyCoverage="partial" />);
  expect(screen.queryByText(/sobrariam/)).toBeNull();
  sendMessage(container,'Posso comprar por R$ 500 à vista?');
  expect(screen.queryByText(/sobrariam/)).toBeNull();
  expect(h.adviceMock).not.toHaveBeenCalled();
  expect(h.classifyMock).not.toHaveBeenCalled();
  expect(h.runActionMock).not.toHaveBeenCalled();
  expect(new ConversationMemory('test-local').getHistory()).toEqual([]);
});
