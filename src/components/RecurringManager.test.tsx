// QA01 — tela de Despesas Fixas (RecurringManager): resumo, ordem, cadastro, pausa e exclusão.
// Dados fictícios. O hook de dados é simulado; a tela é o que está sob teste.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, CreditCard, RecurringTask } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';

const backend = vi.hoisted(() => ({ DATA_BACKEND: 'firebase' }));
vi.mock('../shared/config/backend', () => backend);
const hook = vi.hoisted(() => ({
  state: {
    recurringTasks: [] as RecurringTask[],
    loading: false,
    addRecurring: vi.fn(),
    updateRecurring: vi.fn(),
    removeRecurring: vi.fn(),
  },
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const logError = vi.hoisted(() => vi.fn());

vi.mock('../hooks/useRecurring', () => ({ useRecurring: () => hook.state }));
// Lista do usuário: padrão + uma categoria criada por ele.
vi.mock('../hooks/useCategories', () => ({
  useCategories: () => ({
    categories: ['Moradia', 'Transporte', 'Academia'].map((name, i) => ({
      id: `c${i}`, uid: 'u1', name, normalizedName: name.toLowerCase(), type: 'saida',
      color: '#64748b', isDefault: name !== 'Academia', isActive: true,
    })),
  }),
}));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: logError }));

import RecurringManager from './RecurringManager';

const now = new Date();
const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const lastMonth = '2000-01';

function task(over: Partial<RecurringTask> & Pick<RecurringTask, 'id' | 'description'>): RecurringTask {
  return { value: 0, category: 'Moradia', dueDay: 5, active: true, frequency: 'mensal', ...over };
}

const accounts: Account[] = [
  { id: 'acc-cc', name: 'Conta Fictícia', type: 'corrente' } as Account,
  { id: 'acc-card', name: 'Cartão Fictício', type: 'cartao' } as Account,
];

const cards: CreditCard[] = [
  { id: 'card-1', name: 'Visa Fictício', limit: 1000, closingDay: 29, dueDay: 10, color: '#000', active: true },
  { id: 'card-off', name: 'Cartão Inativo', limit: 1000, closingDay: 5, dueDay: 15, color: '#000', active: false },
];

function money(text: string) {
  // Intl usa espaço não separável entre "R$" e o número.
  return (content: string) => content.replace(/\s/g, ' ').includes(text);
}

beforeEach(() => {
  hook.state.recurringTasks = [];
  hook.state.loading = false;
  hook.state.addRecurring = vi.fn().mockResolvedValue(undefined);
  hook.state.updateRecurring = vi.fn().mockResolvedValue(undefined);
  hook.state.removeRecurring = vi.fn().mockResolvedValue(undefined);
  vi.clearAllMocks();
});

describe('RecurringManager — leitura', () => {
  it('mostra o carregamento enquanto o hook não respondeu', () => {
    hook.state.loading = true;
    render(<RecurringManager uid="u1" />);
    expect(screen.getByText('Carregando despesas fixas...')).toBeInTheDocument();
  });

  it('mostra a lista vazia sem contratos', () => {
    render(<RecurringManager uid="u1" />);
    expect(screen.getByText('Nenhuma despesa fixa registrada.')).toBeInTheDocument();
  });

  it('soma despesas mensais e anuais em centavos, deixa receitas e pausados fora do impacto', () => {
    hook.state.recurringTasks = [
      task({ id: 'm', description: 'Aluguel fictício', value: 150, value_cents: 15000 as Centavos }),
      task({ id: 'a', description: 'IPVA fictício', value: 1200, value_cents: 120000 as Centavos, frequency: 'anual', dueMonth: 3 }),
      task({ id: 'r', description: 'Salário fictício', value: 5000, value_cents: 500000 as Centavos, type: 'entrada' }),
      task({ id: 'p', description: 'Academia pausada', value: 99.9, value_cents: 9990 as Centavos, active: false }),
    ];
    render(<RecurringManager uid="u1" />);

    // 150,00 + 1.200,00/12 = 250,00 por mês; 150,00 × 12 + 1.200,00 = 3.000,00 por ano.
    const impacto = screen.getByText('Por mês').closest('div')!.parentElement!;
    expect(within(impacto).getByText(money('R$ 250,00'))).toBeInTheDocument();
    expect(within(impacto).getByText(money('+ R$ 5.000,00 em receitas fixas'))).toBeInTheDocument();
    const anual = screen.getByText('Por ano').closest('div')!.parentElement!;
    expect(within(anual).getByText(money('R$ 3.000,00'))).toBeInTheDocument();
    // Ativos: 2 despesas + 1 receita; o pausado não conta.
    const ativos = screen.getByText('Ativas').parentElement!;
    expect(within(ativos).getByText('3')).toBeInTheDocument();
  });

  it('não divide uma despesa anual com centavos quebrados para mais (sem arredondar para cima)', () => {
    hook.state.recurringTasks = [
      task({ id: 'a', description: 'Seguro fictício', value: 100.01, value_cents: 10001 as Centavos, frequency: 'anual', dueMonth: 1 }),
    ];
    render(<RecurringManager uid="u1" />);
    const impacto = screen.getByText('Por mês').closest('div')!.parentElement!;
    // 10.001 centavos / 12 = 833 centavos inteiros (o resto não vira centavo extra).
    expect(within(impacto).getByText(money('R$ 8,33'))).toBeInTheDocument();
  });

  it('ordena pendentes, depois executados no mês, depois pausados, com o selo certo', () => {
    hook.state.recurringTasks = [
      task({ id: 'p', description: 'C pausado', active: false }),
      task({ id: 'e', description: 'B executado', lastExecutedMonth: thisMonth }),
      task({ id: 'n', description: 'A pendente', lastExecutedMonth: lastMonth }),
    ];
    render(<RecurringManager uid="u1" />);
    const titles = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent);
    expect(titles).toEqual(['A pendente', 'B executado', 'C pausado']);
    expect(screen.getByText('Pendente')).toBeInTheDocument();
    expect(screen.getByText('Executado')).toBeInTheDocument();
    expect(screen.getByText('Pausado')).toBeInTheDocument();
  });

  it('mostra o cartão da despesa fixa', () => {
    hook.state.recurringTasks = [task({ id: 'c', description: 'Streaming fictício', dueDay: 5, cardId: 'card-1' })];
    render(<RecurringManager uid="u1" accounts={accounts} creditCards={cards} />);
    expect(screen.getByText('Mensal · dia 5')).toBeInTheDocument();
    expect(screen.getByText('Visa Fictício')).toBeInTheDocument();
  });

  it('descreve vencimento anual, regra de dia útil e conta', () => {
    hook.state.recurringTasks = [
      task({ id: 'a', description: 'IPVA fictício', frequency: 'anual', dueMonth: 3, dueDay: 10, businessDayRule: 'postergar', accountId: 'acc-cc' }),
    ];
    render(<RecurringManager uid="u1" accounts={accounts} />);
    expect(screen.getByText('Anual · Mar dia 10 · próximo dia útil · Conta Fictícia')).toBeInTheDocument();
  });
});

describe('RecurringManager — próximo vencimento', () => {
  it('mostra no topo a despesa que vence primeiro, sem contar receita nem pausada', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 10, 12), toFake: ['Date'] });
    try {
      hook.state.recurringTasks = [
        task({ id: 'r', description: 'Salário fictício', type: 'entrada', dueDay: 11 }),
        task({ id: 'p', description: 'Pausada fictícia', active: false, dueDay: 11 }),
        task({ id: 'b', description: 'Internet fictícia', dueDay: 20 }),
        task({ id: 'a', description: 'Aluguel fictício', dueDay: 15 }),
      ];
      render(<RecurringManager uid="u1" />);
      expect(screen.getByTestId('proximo-vencimento')).toHaveTextContent('Aluguel fictício, 15/12');
    } finally { vi.useRealTimers(); }
  });
});

describe('RecurringManager — cadastro', () => {
  function openForm() {
    fireEvent.click(screen.getByTitle('Nova despesa fixa'));
    return {
      desc: screen.getByLabelText('Descrição'),
      value: screen.getByLabelText('Valor Fixo (R$)'),
      submit: screen.getByRole('button', { name: 'Salvar despesa fixa' }),
    };
  }

  it.each([true, false])('Supabase deriva vencimento e valida o prazo (limitado=%s)', async limited => {
    backend.DATA_BACKEND = 'supabase';
    try {
      render(<RecurringManager uid="u1" />);
      const f = openForm();
      fireEvent.change(f.desc, { target: { value: 'Internet' } });
      fireEvent.change(f.value, { target: { value: '89,90' } });
      fireEvent.change(screen.getByLabelText('Primeiro vencimento'), { target: { value: '2027-01-31' } });
      if (limited) {
        fireEvent.click(screen.getByLabelText('Sem data final'));
        const end = screen.getByLabelText('Data final');
        fireEvent.change(end, { target: { value: '2027-01-30' } });
        fireEvent.click(f.submit);
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(hook.state.addRecurring).not.toHaveBeenCalled();
        fireEvent.change(end, { target: { value: '2027-02-28' } });
      }
      fireEvent.click(f.submit);
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      const data = hook.state.addRecurring.mock.calls[0]?.[0];
      expect(data).toMatchObject({ startDate: '2027-01-31', dueDay: 31, frequency: 'mensal' });
      if (limited) expect(data.endDate).toBe('2027-02-28');
      else expect(data).not.toHaveProperty('endDate');
    } finally {
      backend.DATA_BACKEND = 'firebase';
    }
  });

  it('recusa valor zero ou que não é dinheiro sem chamar o banco', async () => {
    render(<RecurringManager uid="u1" />);
    const f = openForm();
    fireEvent.change(f.desc, { target: { value: 'Internet fictícia' } });

    fireEvent.change(f.value, { target: { value: '0,00' } });
    fireEvent.click(f.submit);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Insira um valor válido maior que zero.'));

    fireEvent.change(f.value, { target: { value: 'abc' } });
    fireEvent.click(f.submit);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Insira um valor monetário válido.'));

    expect(hook.state.addRecurring).not.toHaveBeenCalled();
  });

  it('Supabase grava a despesa fixa no cartão, sem conta', async () => {
    backend.DATA_BACKEND = 'supabase';
    try {
      render(<RecurringManager uid="u1" accounts={accounts} creditCards={cards} />);
      const f = openForm();
      fireEvent.change(f.desc, { target: { value: 'Streaming fictício' } });
      fireEvent.change(f.value, { target: { value: '39,90' } });
      const onde = screen.getByLabelText('Onde sai');
      expect(within(onde).getByText('Visa Fictício')).toBeInTheDocument();
      expect(within(onde).queryByText('Cartão Inativo')).not.toBeInTheDocument();
      fireEvent.change(onde, { target: { value: 'card:card-1' } });
      expect(screen.getByText('Entra na fatura do Visa Fictício: fecha dia 29, vence dia 10.')).toBeInTheDocument();
      fireEvent.click(f.submit);
      await waitFor(() => expect(hook.state.addRecurring).toHaveBeenCalledTimes(1));
      expect(hook.state.addRecurring.mock.calls[0]?.[0]).toMatchObject({ accountId: null, cardId: 'card-1' });
    } finally {
      backend.DATA_BACKEND = 'firebase';
    }
  });

  it('Supabase com conta manda cartão vazio', async () => {
    backend.DATA_BACKEND = 'supabase';
    try {
      render(<RecurringManager uid="u1" accounts={accounts} creditCards={cards} />);
      const f = openForm();
      fireEvent.change(f.desc, { target: { value: 'Internet fictícia' } });
      fireEvent.change(f.value, { target: { value: '99,90' } });
      fireEvent.change(screen.getByLabelText('Onde sai'), { target: { value: 'acc-cc' } });
      fireEvent.click(f.submit);
      await waitFor(() => expect(hook.state.addRecurring).toHaveBeenCalledTimes(1));
      expect(hook.state.addRecurring.mock.calls[0]?.[0]).toMatchObject({ accountId: 'acc-cc', cardId: null });
    } finally {
      backend.DATA_BACKEND = 'firebase';
    }
  });

  it('Firebase não oferece cartão', () => {
    render(<RecurringManager uid="u1" accounts={accounts} creditCards={cards} />);
    openForm();
    expect(within(screen.getByLabelText('Onde sai')).queryByText('Visa Fictício')).not.toBeInTheDocument();
  });

  it('grava despesa anual com mês, conta de ativo e regra de dia útil, e fecha o formulário', async () => {
    render(<RecurringManager uid="u1" accounts={accounts} />);
    const f = openForm();
    fireEvent.change(f.desc, { target: { value: 'IPVA fictício' } });
    fireEvent.change(f.value, { target: { value: '1.234,56' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'Transporte' } });
    fireEvent.change(screen.getByLabelText('Frequência'), { target: { value: 'anual' } });
    fireEvent.change(screen.getByLabelText('Dia de Vencimento'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Mês de Vencimento'), { target: { value: '3' } });

    const conta = screen.getByLabelText('Onde sai');
    // Só contas de ativo podem receber o lançamento; o cartão fica fora.
    expect(within(conta).queryByText('Cartão Fictício')).not.toBeInTheDocument();
    fireEvent.change(conta, { target: { value: 'acc-cc' } });
    fireEvent.change(screen.getByLabelText('Fim de semana ou feriado'), { target: { value: 'antecipar' } });
    fireEvent.click(f.submit);

    await waitFor(() => expect(hook.state.addRecurring).toHaveBeenCalledTimes(1));
    expect(hook.state.addRecurring).toHaveBeenCalledWith({
      description: 'IPVA fictício',
      value: 1234.56,
      category: 'Transporte',
      frequency: 'anual',
      dueDay: 31,
      dueMonth: 3,
      accountId: 'acc-cc',
      businessDayRule: 'antecipar',
      active: true,
    });
    await waitFor(() => expect(screen.queryByLabelText('Descrição')).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith('Despesa fixa registrada!');
  });

  it('oferece as categorias criadas pelo usuário', () => {
    render(<RecurringManager uid="u1" />);
    openForm();
    expect(within(screen.getByLabelText('Categoria')).getByText('Academia')).toBeInTheDocument();
  });

  it('despesa mensal não leva mês e sem conta vai como null', async () => {
    render(<RecurringManager uid="u1" />);
    const f = openForm();
    fireEvent.change(f.desc, { target: { value: 'Internet fictícia' } });
    fireEvent.change(f.value, { target: { value: '99,90' } });
    fireEvent.change(screen.getByLabelText('Dia de Vencimento'), { target: { value: '0' } });
    fireEvent.click(f.submit);

    await waitFor(() => expect(hook.state.addRecurring).toHaveBeenCalledTimes(1));
    const payload = hook.state.addRecurring.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('dueMonth');
    expect(payload).toMatchObject({ value: 99.9, dueDay: 1, accountId: null, businessDayRule: 'nenhum' });
  });

  it('mantém o formulário aberto e avisa quando a gravação falha', async () => {
    hook.state.addRecurring = vi.fn().mockRejectedValue(new Error('fixture'));
    render(<RecurringManager uid="u1" />);
    const f = openForm();
    fireEvent.change(f.desc, { target: { value: 'Internet fictícia' } });
    fireEvent.change(f.value, { target: { value: '99,90' } });
    fireEvent.click(f.submit);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Erro ao salvar a despesa fixa. Tente de novo.'));
    expect(logError).toHaveBeenCalledWith('recurring_create', expect.any(Error));
    expect(screen.getByLabelText('Descrição')).toHaveValue('Internet fictícia');
    expect(screen.getByRole('button', { name: 'Salvar despesa fixa' })).not.toBeDisabled();
  });
});

describe('RecurringManager — pausa e exclusão', () => {
  beforeEach(() => {
    hook.state.recurringTasks = [
      task({ id: 't1', description: 'Aluguel fictício', value: 150, value_cents: 15000 as Centavos }),
    ];
  });

  it('pausa um contrato ativo', async () => {
    render(<RecurringManager uid="u1" />);
    fireEvent.click(screen.getByTitle('Pausar'));
    await waitFor(() => expect(hook.state.updateRecurring).toHaveBeenCalledWith('t1', { active: false }));
    expect(toast.success).toHaveBeenCalledWith('Despesa pausada.');
  });

  it('reativa um contrato pausado e avisa se falhar', async () => {
    hook.state.recurringTasks = [task({ id: 't1', description: 'Aluguel fictício', active: false })];
    hook.state.updateRecurring = vi.fn().mockRejectedValue(new Error('fixture'));
    render(<RecurringManager uid="u1" />);
    fireEvent.click(screen.getByTitle('Reativar'));
    await waitFor(() => expect(hook.state.updateRecurring).toHaveBeenCalledWith('t1', { active: true }));
    expect(toast.error).toHaveBeenCalledWith('Erro ao atualizar a despesa.');
    expect(logError).toHaveBeenCalledWith('recurring_update', expect.any(Error));
  });

  it('só exclui depois de confirmar, e cancelar não apaga nada', async () => {
    render(<RecurringManager uid="u1" />);
    fireEvent.click(screen.getByTitle('Remover'));
    const dialog = screen.getByText('Excluir despesa fixa?').closest('.max-w-sm') as HTMLElement;
    expect(within(dialog).getByText('"Aluguel fictício"')).toBeInTheDocument();
    expect(within(dialog).getByText(money('R$ 150,00'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(hook.state.removeRecurring).not.toHaveBeenCalled();
    expect(screen.queryByText('Excluir despesa fixa?')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Remover'));
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(hook.state.removeRecurring).toHaveBeenCalledWith('t1'));
    await waitFor(() => expect(screen.queryByText('Excluir despesa fixa?')).not.toBeInTheDocument());
  });

  it('mantém a confirmação aberta se a exclusão falhar', async () => {
    hook.state.removeRecurring = vi.fn().mockRejectedValue(new Error('fixture'));
    render(<RecurringManager uid="u1" />);
    fireEvent.click(screen.getByTitle('Remover'));
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Erro ao remover a despesa.'));
    expect(logError).toHaveBeenCalledWith('recurring_delete', expect.any(Error));
    expect(screen.getByText('Excluir despesa fixa?')).toBeInTheDocument();
  });
});
