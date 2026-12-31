// QA01 — Controle de Dívidas: validação do cadastro, totais, pagamento de parcela e plano de quitação.
// Dados fictícios; taxa zero onde o valor esperado precisa ser exato.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Debt } from '../../hooks/useDebts';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { Centavos } from '../../shared/types/money';

const hook = vi.hoisted(() => ({
  state: {
    debts: [] as Debt[],
    loading: false,
    error: null as Error | null,
    refresh: vi.fn(),
    addDebt: vi.fn(),
    updateDebt: vi.fn(),
    deleteDebt: vi.fn(),
  },
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const logError = vi.hoisted(() => vi.fn());
const register = vi.hoisted(() => vi.fn());

vi.mock('../../hooks/useDebts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../hooks/useDebts')>();
  return { ...real, useDebts: () => hook.state };
});
vi.mock('../../shared/components/ui', () => ({ LoadingPage: ({ label }: { label: string }) => <p>{label}</p> }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: logError }));

// O banco abate o saldo e guarda o histórico; aqui interessa o que a tela pede a ele.
vi.mock('./debtPayments', async (importOriginal) => ({ ...await importOriginal<typeof import('./debtPayments')>(), registerDebtPayment: register }));
const statement = vi.hoisted(() => vi.fn());
vi.mock('../statementMatch/statementSearch', async (importOriginal) => ({
  ...await importOriginal<typeof import('../statementMatch/statementSearch')>(), searchStatement: statement,
}));
vi.mock('./DebtPaymentHistory', () => ({ DebtPaymentHistory: () => null }));

import { DebtPaymentError } from './debtPayments';
import DebtModule from './DebtModule';

function debt(over: Partial<Debt> & Pick<Debt, 'id' | 'name'>): Debt {
  return {
    uid: 'u1',
    creditor: 'Credor fictício',
    totalCents: 120000 as Centavos,
    remainingCents: 120000 as Centavos,
    interestRate: 0,
    installments: 12,
    paidInstallments: 0,
    dueDayOfMonth: 10,
    startDate: '2026-01-10',
    category: 'emprestimo',
    active: true,
    createdAt: '2026-01-10T00:00:00Z',
    ...over,
  } as Debt;
}

const money = (text: string) => (content: string) => content.replace(/\s/g, ' ').includes(text);
const card = (label: string) => screen.getByText(label, { selector: 'p' }).parentElement as HTMLElement;

beforeEach(() => {
  hook.state.debts = [];
  hook.state.loading = false;
  hook.state.error = null;
  hook.state.addDebt = vi.fn().mockResolvedValue(undefined);
  hook.state.updateDebt = vi.fn().mockResolvedValue(undefined);
  hook.state.deleteDebt = vi.fn().mockResolvedValue(undefined);
  vi.clearAllMocks();
  register.mockReset().mockResolvedValue({ active: true });
  statement.mockReset().mockResolvedValue([]);
});

/** «Paguei a parcela» sem nada no extrato. */
const payInstallment = async () => {
  fireEvent.click(screen.getByTitle('Registrar pagamento'));
  const button = await screen.findByRole('button', { name: 'Registrar parcela' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};

const payment = (debtId: string, amountCents: number, countsInstallment = true) =>
  ({ debtId, amountCents, countsInstallment, paidOn: todayLocalISO(), source: 'manual' });

describe('Controle de Dívidas — leitura', () => {
  it('mostra o carregamento e depois o estado vazio', () => {
    hook.state.loading = true;
    const { rerender } = render(<DebtModule uid="u1" />);
    expect(screen.getByText('Carregando dívidas...')).toBeInTheDocument();
    hook.state.loading = false;
    rerender(<DebtModule uid="u1" />);
    expect(screen.getByText('Nenhuma dívida ativa')).toBeInTheDocument();
    expect(screen.queryByText('Plano de Quitação')).not.toBeInTheDocument();
  });

  it('avisa quanto da parcela mensal já vem descontado do salário', () => {
    hook.state.debts = [
      debt({ id: 'a', name: 'Empréstimo A', remainingCents: 120000 as Centavos, installments: 12 }),
      debt({ id: 'f', name: 'Consignado fictício (rubrica 900010)', category: 'emprestimo', remainingCents: 30000 as Centavos, installments: 6 }),
    ];
    render(<DebtModule uid="u1" />);
    expect(within(card('Pagamento Mensal Estimado')).getByText(money('R$ 150,00'))).toBeInTheDocument();
    expect(within(card('Pagamento Mensal Estimado')).getByText(money('R$ 50,00 já vêm descontados do salário'))).toBeInTheDocument();
  });

  it('soma só as dívidas ativas e separa as quitadas', () => {
    hook.state.debts = [
      debt({ id: 'a', name: 'Empréstimo A', remainingCents: 120000 as Centavos, installments: 12 }),
      debt({ id: 'b', name: 'Empréstimo B', remainingCents: 60000 as Centavos, installments: 6 }),
      debt({ id: 'q', name: 'Quitada C', remainingCents: 0 as Centavos, installments: 4, paidInstallments: 4, active: false }),
    ];
    render(<DebtModule uid="u1" />);
    // 1.200,00 + 600,00 restantes; parcelas de 100,00 + 100,00 com juro zero.
    expect(within(card('Dívida Total Restante')).getByText(money('R$ 1.800,00'))).toBeInTheDocument();
    expect(within(card('Pagamento Mensal Estimado')).getByText(money('R$ 200,00'))).toBeInTheDocument();
    expect(within(card('Dívidas Ativas')).getByText('2')).toBeInTheDocument();
    expect(within(card('Dívidas Ativas')).getByText('1 já quitada')).toBeInTheDocument();
    expect(screen.getByText('Quitadas')).toBeInTheDocument();
    expect(screen.getByText('Quitado')).toBeInTheDocument();
    // A quitada não oferece registrar pagamento; as duas ativas oferecem.
    expect(screen.getAllByTitle('Registrar pagamento')).toHaveLength(2);
  });

  it('usa o mínimo estimado como orçamento padrão do plano e compara as duas estratégias', () => {
    hook.state.debts = [
      debt({ id: 'a', name: 'Cartão caro', remainingCents: 100000 as Centavos, interestRate: 0.08, installments: 10 }),
      debt({ id: 'b', name: 'Empréstimo barato', remainingCents: 30000 as Centavos, interestRate: 0.01, installments: 10 }),
    ];
    render(<DebtModule uid="u1" />);
    expect(screen.getByText('Plano de Quitação')).toBeInTheDocument();
    expect(screen.getByText('Avalanche (maior juro primeiro)')).toBeInTheDocument();
    expect(screen.getByText('Bola de neve (menor saldo primeiro)')).toBeInTheDocument();
    expect(screen.getByText(/Vazio usa o mínimo estimado/)).toBeInTheDocument();
    // Orçamento inválido volta ao mínimo, sem quebrar a tela.
    fireEvent.change(screen.getByLabelText('Orçamento mensal para dívidas (R$)'), { target: { value: 'abc' } });
    expect(screen.getAllByText('Prazo de quitação').length).toBeGreaterThan(0);
  });
});

describe('Controle de Dívidas — cadastro', () => {
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const openBank = () => fireEvent.click(screen.getByRole('button', { name: 'Adicionar Dívida' }));
  const open = () => { openBank(); fill('Como é a parcela', 'price'); };
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

  it('mostra cada erro e não grava nada com o formulário vazio', async () => {
    render(<DebtModule uid="u1" />);
    open();
    save();
    expect(await screen.findByText('Nome obrigatório')).toBeInTheDocument();
    expect(screen.getByText('Credor obrigatório')).toBeInTheDocument();
    expect(screen.getByText('Valor inválido')).toBeInTheDocument();
    expect(screen.getByText('Número de parcelas entre 1 e 600')).toBeInTheDocument();
    expect(screen.getByText('Dia inválido (1-31)')).toBeInTheDocument();
    expect(screen.getByText('Informe a taxa (use 0 se não houver juros)')).toBeInTheDocument();
    expect(hook.state.addDebt).not.toHaveBeenCalled();
  });

  it('empréstimo de banco: basta a parcela, quantas são e quantas pagou', async () => {
    render(<DebtModule uid="u1" />);
    openBank();
    save();
    expect(await screen.findByText('Informe o valor da parcela')).toBeInTheDocument();
    fill('Nome da dívida', 'Empréstimo fictício');
    fill('Credor', 'Banco fictício');
    fill('Valor da parcela (R$)', '500,00');
    fill('Nº de parcelas', '48');
    fill('Parcelas já pagas', '6');
    fill('Dia do vencimento', '5');
    expect(screen.getByText(money('Faltam 42 parcelas, R$ 21.000,00 a pagar.'))).toBeInTheDocument();
    fill('Saldo para quitar no banco (R$, opcional)', '99.000,00');
    save();
    expect(await screen.findByText(/não combina com as parcelas/)).toBeInTheDocument();
    expect(hook.state.addDebt).not.toHaveBeenCalled();
    fill('Saldo para quitar no banco (R$, opcional)', '');
    save();
    await waitFor(() => expect(hook.state.addDebt).toHaveBeenCalledTimes(1));
    expect(hook.state.addDebt).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Empréstimo fictício', totalCents: 2_400_000, remainingCents: 2_100_000, interestRate: 0,
      installments: 48, paidInstallments: 6, dueDayOfMonth: 5, amortization: 'price', category: 'emprestimo',
    }));
  });

  it('descontado no contracheque: grava o código no nome, para ligar com a folha', async () => {
    render(<DebtModule uid="u1" />);
    openBank();
    fill('Nome da dívida', 'Consignado fictício');
    fill('Credor', 'Banco fictício');
    fill('Valor da parcela (R$)', '500,00');
    fill('Nº de parcelas', '48');
    fireEvent.click(screen.getByLabelText('Vem descontado no contracheque'));
    expect(screen.queryByLabelText('Dia do vencimento')).not.toBeInTheDocument();
    fill('Código do desconto no contracheque', '12');
    save();
    expect(await screen.findByText('O código tem 6 números')).toBeInTheDocument();
    fill('Código do desconto no contracheque', '900010');
    save();
    await waitFor(() => expect(hook.state.addDebt).toHaveBeenCalledTimes(1));
    expect(hook.state.addDebt).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Consignado fictício (rubrica 900010)', category: 'emprestimo', dueDayOfMonth: 1,
    }));
  });

  it('não trata taxa em branco como 0%: pede o número, e aceita 0 dito de propósito', async () => {
    render(<DebtModule uid="u1" />);
    open();
    fill('Nome da dívida', 'Empréstimo fictício');
    fill('Credor', 'Banco fictício');
    fill('Valor total (R$)', '500,00');
    fill('Taxa de juros a.m. (%)', '   ');
    fill('Nº de parcelas', '5');
    fill('Dia do vencimento', '5');
    save();
    expect(await screen.findByText('Informe a taxa (use 0 se não houver juros)')).toBeInTheDocument();
    expect(hook.state.addDebt).not.toHaveBeenCalled();

    fill('Taxa de juros a.m. (%)', '0');
    save();
    await waitFor(() => expect(hook.state.addDebt).toHaveBeenCalledTimes(1));
    expect((hook.state.addDebt.mock.calls[0]![0] as Record<string, unknown>)['interestRate']).toBe(0);
  });

  it('recusa valor zero, taxa de 100% ao mês, 601 parcelas e dia 32', async () => {
    render(<DebtModule uid="u1" />);
    open();
    fill('Nome da dívida', 'Empréstimo fictício');
    fill('Credor', 'Banco fictício');
    fill('Valor total (R$)', '0,00');
    fill('Taxa de juros a.m. (%)', '100');
    fill('Nº de parcelas', '601');
    fill('Dia do vencimento', '32');
    save();
    expect(await screen.findByText('Valor deve ser positivo')).toBeInTheDocument();
    expect(screen.getByText('Taxa entre 0 e 99,99% ao mês')).toBeInTheDocument();
    expect(screen.getByText('Número de parcelas entre 1 e 600')).toBeInTheDocument();
    expect(screen.getByText('Dia inválido (1-31)')).toBeInTheDocument();
    expect(hook.state.addDebt).not.toHaveBeenCalled();
  });

  it('grava em centavos com a taxa como fração e o saldo igual ao total', async () => {
    render(<DebtModule uid="u1" />);
    open();
    fill('Nome da dívida', '  Financiamento fictício  ');
    fill('Credor', 'Banco fictício');
    fill('Valor total (R$)', '12.000,50');
    fill('Taxa de juros a.m. (%)', '1,85');
    fill('Nº de parcelas', '24');
    fill('Dia do vencimento', '15');
    fill('Data de início', '2026-12-01');
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'financiamento' } });
    save();

    await waitFor(() => expect(hook.state.addDebt).toHaveBeenCalledTimes(1));
    const dto = hook.state.addDebt.mock.calls[0]![0] as Record<string, unknown>;
    expect(dto).toMatchObject({
      name: 'Financiamento fictício',
      creditor: 'Banco fictício',
      totalCents: 1200050,
      remainingCents: 1200050,
      installments: 24,
      paidInstallments: 0,
      dueDayOfMonth: 15,
      startDate: '2026-12-01',
      category: 'financiamento',
      active: true,
    });
    expect(dto['interestRate']).toBeCloseTo(0.0185, 10);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Adicionar dívida' })).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith('Dívida adicionada com sucesso.');
  });

  it('mantém o formulário aberto e avisa quando a gravação falha', async () => {
    hook.state.addDebt = vi.fn().mockRejectedValue(new Error('fixture'));
    render(<DebtModule uid="u1" />);
    open();
    fill('Nome da dívida', 'Empréstimo fictício');
    fill('Credor', 'Banco fictício');
    fill('Valor total (R$)', '500,00');
    fill('Taxa de juros a.m. (%)', '0');
    fill('Nº de parcelas', '5');
    fill('Dia do vencimento', '5');
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Erro ao salvar dívida. Tente novamente.'));
    expect(logError).toHaveBeenCalledWith('debt_add', expect.any(Error));
    expect(screen.getByRole('dialog', { name: 'Adicionar dívida' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nome da dívida')).toHaveValue('Empréstimo fictício');
  });
});

describe('Controle de Dívidas — pagamento de parcela', () => {
  it('registra uma parcela: soma uma paga e abate o saldo', async () => {
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 20000 as Centavos, installments: 3, paidInstallments: 1 })];
    render(<DebtModule uid="u1" />);
    await payInstallment();
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('a', 10000)));
    expect(toast.success).toHaveBeenCalledWith('Pagamento registrado.');
  });

  it('a última parcela zera o saldo e encerra a dívida', async () => {
    register.mockResolvedValue({ active: false });
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 10000 as Centavos, installments: 3, paidInstallments: 2 })];
    render(<DebtModule uid="u1" />);
    await payInstallment();
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('a', 10000)));
    expect(toast.success).toHaveBeenCalledWith('Dívida quitada!');
  });

  it('com juros, só a parte da parcela que abate a dívida sai do saldo', async () => {
    // 100.000 a 2% em 2 parcelas: juro 2.000; parcela Price = 51.505; abate 51.505 − 2.000 = 49.505.
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 100000 as Centavos, interestRate: 0.02, installments: 2 })];
    render(<DebtModule uid="u1" />);
    await payInstallment();
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    expect(register).toHaveBeenCalledWith('u1', payment('a', 49505));
  });

  it('avisa e libera os botões quando o registro falha', async () => {
    register.mockRejectedValue(new Error('fixture'));
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A' })];
    render(<DebtModule uid="u1" />);
    await payInstallment();
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abater o pagamento');
    expect(logError).toHaveBeenCalledWith('debt_update', expect.any(Error));
    expect(screen.getByTitle('Registrar pagamento')).not.toBeDisabled();
  });
});

describe('Controle de Dívidas — pagamento escolhido no extrato', () => {
  const emprestimo = () => debt({ id: 'a', name: 'Empréstimo Fulana', remainingCents: 100_000 as Centavos, interestRate: 0.02, installments: 2, createdAt: '2020-01-01T12:00:00Z' });
  const pix = (id: string, valueCents: number, description = 'PIX TRANSF FULANA') => ({ id, description, date: todayLocalISO(), valueCents });

  it('mostra o que combina, liga o lançamento e abate só a parte que não é juro', async () => {
    hook.state.debts = [emprestimo()];
    statement.mockResolvedValue([pix('mercado', 9_000, 'MERCADO'), pix('tx1', 51_505)]);
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByTitle('Registrar pagamento'));
    fireEvent.click(await screen.findByLabelText(/PIX TRANSF FULANA/));
    expect(screen.queryByLabelText(/MERCADO/)).not.toBeInTheDocument();
    expect(screen.getByText(money('Abate R$ 495,05 do saldo de R$ 1.000,00 e conta como parcela paga'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar parcela' }));
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', expect.objectContaining({
      debtId: 'a', amountCents: 49_505, countsInstallment: true, source: 'extrato', transactionId: 'tx1',
    })));
  });

  it('com sugestão na tela, pede a escolha; fora do extrato, segue à mão', async () => {
    hook.state.debts = [emprestimo()];
    statement.mockResolvedValue([pix('tx1', 51_505)]);
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByTitle('Registrar pagamento'));
    await screen.findByLabelText(/PIX TRANSF FULANA/);
    fireEvent.click(screen.getByRole('button', { name: 'Registrar parcela' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha o lançamento do extrato');
    expect(register).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('Não está no extrato: registrar à mão'));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar parcela' }));
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('a', 49_505)));
  });

  it('com juros, o pagamento mais antigo do extrato entra antes do mais novo', async () => {
    hook.state.debts = [emprestimo()];
    statement.mockResolvedValue([pix('tx1', 51_505)]);
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByTitle('Registrar pagamento'));
    fireEvent.click(await screen.findByLabelText(/PIX TRANSF FULANA/));
    statement.mockResolvedValue([{ ...pix('velho', 51_505, 'EMPRESTIMO FULANA'), date: '2000-01-10' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Registrar parcela' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Abata antes o pagamento mais antigo desta dívida: EMPRESTIMO FULANA');
    expect(register).not.toHaveBeenCalled();
  });

  it('valor menor que a parcela de uma dívida com juros não é abatido às cegas', async () => {
    hook.state.debts = [emprestimo()];
    statement.mockResolvedValue([pix('tx1', 10_000)]);
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abater pagamento' }));
    fireEvent.click(screen.getByRole('button', { name: 'Procurar no extrato' }));
    fireEvent.click(await screen.findByLabelText(/PIX TRANSF FULANA/));
    expect(screen.getByText(/É menos que a parcela de uma dívida com juros/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abater' })).toBeDisabled();
  });

  it('sem conseguir ler o extrato, avisa e deixa registrar à mão', async () => {
    hook.state.debts = [emprestimo()];
    statement.mockRejectedValue(new Error('rede'));
    render(<DebtModule uid="u1" />);
    await payInstallment();
    expect(screen.getByText(/Não deu para conferir o extrato/)).toBeInTheDocument();
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('a', 49_505)));
  });

  it('consignado continua em um toque: a parcela sai no contracheque', async () => {
    hook.state.debts = [debt({ id: 'f', name: 'Consignado fictício (rubrica 900010)', remainingCents: 20_000 as Centavos, installments: 2 })];
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByTitle('Registrar pagamento'));
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('f', 10_000)));
    expect(statement).not.toHaveBeenCalled();
  });
});

describe('Controle de Dívidas — exclusão', () => {
  const remove = () => fireEvent.click(screen.getByTitle('Excluir dívida'));
  const dialog = () => screen.getByRole('dialog', { name: 'Confirmar exclusão da dívida' });

  it('só apaga depois de confirmar, mostrando qual dívida sai', async () => {
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 45000 as Centavos })];
    render(<DebtModule uid="u1" />);
    remove();
    expect(hook.state.deleteDebt).not.toHaveBeenCalled();
    expect(within(dialog()).getByText('Empréstimo A')).toBeInTheDocument();
    expect(within(dialog()).getByText(money('R$ 450,00 restantes'))).toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(hook.state.deleteDebt).toHaveBeenCalledWith('a'));
    expect(toast.success).toHaveBeenCalledWith('Dívida removida.');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirmar exclusão da dívida' })).not.toBeInTheDocument());
  });

  it('cancelar fecha sem apagar', () => {
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A' })];
    render(<DebtModule uid="u1" />);
    remove();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog', { name: 'Confirmar exclusão da dívida' })).not.toBeInTheDocument();
    expect(hook.state.deleteDebt).not.toHaveBeenCalled();
  });

  it('se a exclusão falha, avisa e mantém a confirmação aberta', async () => {
    hook.state.deleteDebt = vi.fn().mockRejectedValue(new Error('fixture'));
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A' })];
    render(<DebtModule uid="u1" />);
    remove();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Erro ao remover dívida.'));
    expect(logError).toHaveBeenCalledWith('debt_delete', expect.any(Error));
    expect(dialog()).toBeInTheDocument();
    expect(within(dialog()).getByRole('button', { name: 'Excluir' })).toBeEnabled();
  });
});

describe('Controle de Dívidas — lote B: já pago e abater à mão', () => {
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('cadastra com valor já pago e parcelas já pagas: o saldo começa no restante', async () => {
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Dívida' }));
    fill('Como é a parcela', 'price');
    fill('Nome da dívida', 'Financiamento fictício');
    fill('Credor', 'Banco fictício');
    fill('Valor total (R$)', '1.000,00');
    fill('Valor já pago (R$)', '250,00');
    fill('Taxa de juros a.m. (%)', '0');
    fill('Nº de parcelas', '10');
    fill('Parcelas já pagas', '2');
    fill('Dia do vencimento', '5');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(hook.state.addDebt).toHaveBeenCalledTimes(1));
    expect(hook.state.addDebt.mock.calls[0]![0]).toMatchObject({ totalCents: 100000, remainingCents: 75000, paidInstallments: 2 });
  });

  it('recusa já pago maior ou igual ao total, e parcelas pagas além do prazo', async () => {
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Dívida' }));
    fill('Como é a parcela', 'price');
    fill('Nome da dívida', 'X');
    fill('Credor', 'Y');
    fill('Valor total (R$)', '100,00');
    fill('Valor já pago (R$)', '100,00');
    fill('Taxa de juros a.m. (%)', '0');
    fill('Nº de parcelas', '3');
    fill('Parcelas já pagas', '3');
    fill('Dia do vencimento', '5');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('O já pago deve ser menor que o valor total')).toBeInTheDocument();
    expect(screen.getByText('Deve ser menor que o nº de parcelas')).toBeInTheDocument();
    expect(hook.state.addDebt).not.toHaveBeenCalled();
  });

  it('abate o valor digitado e conta uma parcela', async () => {
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 50000 as Centavos, installments: 5, paidInstallments: 1 })];
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abater pagamento' }));
    const dialog = screen.getByRole('dialog', { name: 'Abater pagamento' });
    fireEvent.change(within(dialog).getByLabelText('Valor pago (R$)'), { target: { value: '123,45' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abater' }));
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('a', 12345)));
    expect(toast.success).toHaveBeenCalledWith('Pagamento abatido.');
  });

  it('sem contar parcela, só o saldo cai; valor acima do saldo é recusado', async () => {
    register.mockResolvedValue({ active: false });
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 10000 as Centavos, installments: 5, paidInstallments: 1 })];
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abater pagamento' }));
    const dialog = screen.getByRole('dialog', { name: 'Abater pagamento' });
    fireEvent.change(within(dialog).getByLabelText('Valor pago (R$)'), { target: { value: '200,00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abater' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Valor maior que o saldo');
    expect(register).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.change(within(dialog).getByLabelText('Valor pago (R$)'), { target: { value: '100,00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abater' }));
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('a', 10000, false)));
    expect(toast.success).toHaveBeenCalledWith('Dívida quitada!');
  });

  it('na última parcela, pagamento parcial só entra sem contar parcela', async () => {
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 50000 as Centavos, installments: 5, paidInstallments: 4 })];
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abater pagamento' }));
    const dialog = screen.getByRole('dialog', { name: 'Abater pagamento' });
    fireEvent.change(within(dialog).getByLabelText('Valor pago (R$)'), { target: { value: '10,00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abater' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A última parcela precisa quitar o saldo');
    expect(register).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abater' }));
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('a', 1000, false)));
  });

  it('abate a partir do saldo atual quando a dívida muda com o formulário aberto', async () => {
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 50000 as Centavos, installments: 5, paidInstallments: 1 })];
    const { rerender } = render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abater pagamento' }));
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 30000 as Centavos, installments: 5, paidInstallments: 2 })];
    rerender(<DebtModule uid="u1" />);
    const dialog = screen.getByRole('dialog', { name: 'Abater pagamento' });
    fireEvent.change(within(dialog).getByLabelText('Valor pago (R$)'), { target: { value: '100,00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abater' }));
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('a', 10000)));
  });

  it('dívida quitada pelo saldo antes da última parcela aparece como quitada e sem ações de pagamento', () => {
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 0 as Centavos, installments: 5, paidInstallments: 1, active: false })];
    render(<DebtModule uid="u1" />);
    expect(screen.getByText('Quitado')).toBeInTheDocument();
    expect(screen.queryByTitle('Registrar pagamento')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abater pagamento' })).not.toBeInTheDocument();
  });
});

describe('Controle de Dívidas — financiamento com parcela que diminui', () => {
  const imovel = () => debt({
    id: 'casa', name: 'Imóvel fictício', category: 'financiamento', totalCents: 20_000_000 as Centavos, remainingCents: 12_000_000 as Centavos,
    interestRate: 0.005, installments: 200, paidInstallments: 80, amortization: 'sac', monthlyFeeCents: 1_500 as Centavos,
  });

  it('mostra a parcela separada e abate só a amortização', async () => {
    hook.state.debts = [imovel()];
    render(<DebtModule uid="u1" />);
    expect(within(card('Pagamento Mensal Estimado')).getByText(money('R$ 1.615,00'))).toBeInTheDocument();
    expect(screen.getByText(money('R$ 1.000,00 abatem a dívida e R$ 600,00 são juros, mais R$ 15,00 de seguro e taxas'))).toBeInTheDocument();
    await payInstallment();
    await waitFor(() => expect(register).toHaveBeenCalledWith('u1', payment('casa', 100_000)));
  });

  it('atualiza o saldo e as parcelas com os números do banco', async () => {
    hook.state.debts = [imovel()];
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar saldo' }));
    const dialog = screen.getByRole('dialog', { name: 'Atualizar saldo' });
    fireEvent.change(within(dialog).getByLabelText('Saldo devedor (R$)'), { target: { value: '300.000,00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Atualizar' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('não pode passar do valor total');
    fireEvent.change(within(dialog).getByLabelText('Saldo devedor (R$)'), { target: { value: '120.350,10' } });
    fireEvent.change(within(dialog).getByLabelText('Parcelas que faltam'), { target: { value: '119' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Atualizar' }));
    await waitFor(() => expect(hook.state.updateDebt).toHaveBeenCalledWith('casa', { remainingCents: 12_035_010, paidInstallments: 81 }));
  });

  it('cadastra com o saldo de hoje e as taxas do mês', async () => {
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Dívida' }));
    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fill('Como é a parcela', 'sac');
    fill('Nome da dívida', 'Imóvel'); fill('Credor', 'Banco'); fill('Valor total (R$)', '200.000,00');
    fill('Taxa de juros a.m. (%)', '0,5'); fill('Nº de parcelas', '200'); fill('Parcelas já pagas', '80'); fill('Dia do vencimento', '12');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Informe o saldo devedor de hoje')).toBeInTheDocument();
    fill('Saldo devedor hoje (R$)', '120.000,00'); fill('Seguro e taxas por mês (R$)', '15,00');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(hook.state.addDebt).toHaveBeenCalledWith(expect.objectContaining({
      totalCents: 20_000_000, remainingCents: 12_000_000, amortization: 'sac', monthlyFeeCents: 1_500, interestRate: 0.005, paidInstallments: 80,
    })));
  });
});

describe('Controle de Dívidas — valor combinado, sem juros', () => {
  const fulana = () => debt({
    id: 'f', name: 'Empréstimo Fulana', totalCents: 1_120_000 as Centavos, remainingCents: 420_000 as Centavos,
    interestRate: 0, installments: 45, paidInstallments: 28, fixedPaymentCents: 25_000 as Centavos,
  });

  it('cadastra só com total, já pago e valor por mês, e mostra quantas faltam', async () => {
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Dívida' }));
    const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fill('Como é a parcela', 'fixo');
    expect(screen.queryByLabelText('Taxa de juros a.m. (%)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Nº de parcelas')).not.toBeInTheDocument();
    fill('Nome da dívida', 'Empréstimo Fulana'); fill('Credor', 'Fulana'); fill('Valor total (R$)', '11.200,00');
    fill('Valor já pago (R$)', '7.000,00'); fill('Parcelas já pagas', '28'); fill('Dia do vencimento', '30');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Informe o valor combinado por mês')).toBeInTheDocument();
    fill('Valor combinado por mês (R$)', '250,00');
    expect(screen.getByText(money('Faltam 17 parcelas: 16 de R$ 250,00 e a última de R$ 200,00'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(hook.state.addDebt).toHaveBeenCalledWith(expect.objectContaining({
      totalCents: 1_120_000, remainingCents: 420_000, fixedPaymentCents: 25_000, interestRate: 0, amortization: 'price', installments: 45, paidInstallments: 28,
    })));
  });

  it('mostra o valor combinado e acerta o saldo sem pedir parcelas', async () => {
    hook.state.debts = [fulana()];
    render(<DebtModule uid="u1" />);
    expect(within(card('Pagamento Mensal Estimado')).getByText(money('R$ 250,00'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar saldo' }));
    const dialog = screen.getByRole('dialog', { name: 'Atualizar saldo' });
    expect(within(dialog).queryByLabelText('Parcelas que faltam')).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Saldo devedor (R$)'), { target: { value: '3.950,00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Atualizar' }));
    await waitFor(() => expect(hook.state.updateDebt).toHaveBeenCalledWith('f', { remainingCents: 395_000, paidInstallments: 28 }));
  });
});

describe('Controle de Dívidas — quando algo falha ou já acabou', () => {
  it('falha ao carregar não vira "nenhuma dívida" nem total zero, e dá para tentar de novo', () => {
    hook.state.error = new Error('fixture');
    render(<DebtModule uid="u1" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível carregar suas dívidas');
    expect(screen.queryByText('Nenhuma dívida ativa')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dividas-resumo')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adicionar Dívida' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(hook.state.refresh).toHaveBeenCalledTimes(1);
  });

  it('falha numa releitura mantém os valores e avisa que são da última leitura', () => {
    hook.state.error = new Error('fixture');
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A' })];
    render(<DebtModule uid="u1" />);
    expect(screen.getByRole('alert')).toHaveTextContent('são da última leitura');
    expect(within(card('Dívida Total Restante')).getByText(money('R$ 1.200,00'))).toBeInTheDocument();
  });

  it('«Paguei a parcela» mostra o motivo que o banco deu, sem registrar o erro de novo', async () => {
    register.mockRejectedValue(new DebtPaymentError('closed', 'Essa dívida já está quitada.'));
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A' })];
    render(<DebtModule uid="u1" />);
    await payInstallment();
    expect(await screen.findByRole('alert')).toHaveTextContent('Essa dívida já está quitada.');
    expect(logError).not.toHaveBeenCalled();
  });

  it('dívida quitada pelo saldo não mostra vencimento nem parcela', () => {
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A', remainingCents: 0 as Centavos, installments: 5, paidInstallments: 1, active: false })];
    render(<DebtModule uid="u1" />);
    expect(screen.queryByText(/Vence/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Parcela:/)).not.toBeInTheDocument();
  });

  it('consignado diz que sai no contracheque, em vez de um vencimento', () => {
    hook.state.debts = [debt({ id: 'f', name: 'Consignado fictício (rubrica 900010)', dueDayOfMonth: 1 })];
    render(<DebtModule uid="u1" />);
    expect(screen.getByText('Descontado no contracheque')).toBeInTheDocument();
    expect(screen.queryByText(/Vence/)).not.toBeInTheDocument();
  });
});

describe('Controle de Dívidas — janelas', () => {
  it.each([
    ['Adicionar Dívida', 'Adicionar dívida'],
    ['Ler contrato', 'Ler contrato do banco'],
    ['Abater pagamento', 'Abater pagamento'],
    ['Atualizar saldo', 'Atualizar saldo'],
    ['Excluir dívida Empréstimo A', 'Confirmar exclusão da dívida'],
  ])('%s: Esc fecha e o foco volta ao botão', (button, name) => {
    hook.state.debts = [debt({ id: 'a', name: 'Empréstimo A' })];
    render(<DebtModule uid="u1" />);
    const opener = screen.getByRole('button', { name: button });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('dialog', { name })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
