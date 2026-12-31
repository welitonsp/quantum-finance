import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Debt } from '../../hooks/useDebts';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import { billName, detectRecurringBills, isBillTracked } from '../recurring/detectedBills';
import { BillForm } from './BillForm';
import { BillSuggestions } from './BillSuggestions';
import { billsToAsk } from './billSuggestions';

// Dados fictícios.
const addRecurring = vi.fn();
const removeRecurring = vi.fn();
vi.mock('../../hooks/useRecurring', () => ({ useRecurring: () => ({ addRecurring, removeRecurring }) }));

const TODAY = '2026-12-31';
let seq = 0;
const monthly = (description: string, category: string, rows: Array<[string, number]>, extra: Partial<Transaction> = {}) =>
  rows.map(([date, cents]) => ({ id: `t${++seq}`, description, category, date, value_cents: cents, type: 'saida', accountId: 'banco', ...extra }) as unknown as Transaction);

// O dia mudou no ano (12, 5, 10 → 30), há mês sem pagamento e o último valor subiu.
const combo = monthly('PIX QRS VIVAZ30 12', 'Celular e internet', [
  ['2025-12-12', 4_100], ['2026-01-05', 4_500], ['2026-03-15', 4_100], ['2026-07-10', 7_000],
  ['2026-09-30', 24_000], ['2026-10-30', 24_000], ['2026-12-02', 24_000], ['2026-12-30', 27_000]]);
const every = (day: number, cents: number): Array<[string, number]> =>
  ['08', '09', '10', '11', '12'].map(m => [`2026-${m}-${String(day).padStart(2, '0')}`, cents]);
const school = monthly('PIX QRS FULANO', 'Mensalidade escolar', every(28, 90_000));
const invoice = monthly('PIX QRS BANCO X', 'Fatura Banco X', every(5, 30_000));
const loan = monthly('PIX TRANSF BELTRANA', 'Empréstimos', every(29, 25_000));
const loose = monthly('PIX TRANSF CICRANO', 'Diversos', [['2026-08-10', 9_000], ['2026-09-10', 90_000], ['2026-10-10', 20_000], ['2026-11-10', 60_000], ['2026-12-10', 4_000]]);
const all = [...combo, ...school, ...invoice, ...loan, ...loose];
const debt = {
  id: 'd1', name: 'Empréstimo Beltrana', remainingCents: 500_000, totalCents: 500_000, interestRate: 0, installments: 20, paidInstallments: 0,
  dueDayOfMonth: 29, startDate: '2026-01-01', active: true, fixedPaymentCents: 25_000,
} as unknown as Debt;
const ask = (over: Partial<Parameters<typeof billsToAsk>[0]> = {}, later: Record<string, string> = {}) =>
  billsToAsk({ today: TODAY, tasks: [], debts: [debt], transactions: all, hiddenKeys: [], ...over }, later).map(b => billName(b.label));
const task = (over: Partial<RecurringTask>) => ({ id: 'x', description: 'X', value: 1, category: 'Outros', type: 'saida', frequency: 'mensal', dueDay: 1, ...over }) as RecurringTask;

describe('billsToAsk', () => {
  it('pergunta as contas de valor parecido e deixa fatura, parcela de dívida e gasto que varia de fora', () => {
    expect(ask()).toEqual(['Fulano', 'Vivaz']);
  });

  it('a conta de valor perto da parcela de uma dívida continua na pergunta', () => {
    // 240,00 está a menos de 5% de 250,00, mas quem paga a dívida é a Beltrana.
    expect(ask({ transactions: [...combo, ...loan] })).toEqual(['Vivaz']);
    expect(ask({ transactions: combo })).toEqual(['Vivaz']);
    const priced = { ...debt, fixedPaymentCents: null } as unknown as Debt;
    expect(ask({ transactions: [...combo, ...loan], debts: [priced] })).toEqual(['Vivaz']);
  });

  it('não pergunta a oculta nem a adiada, até chegar o dia', () => {
    const key = detectRecurringBills(combo, TODAY).bills[0]!.key;
    expect(ask({ hiddenKeys: [key] })).toEqual(['Fulano']);
    expect(ask({}, { [key]: '2027-01-30' })).toEqual(['Fulano']);
    expect(ask({}, { [key]: TODAY })).toEqual(['Fulano', 'Vivaz']);
  });

  it('o vencimento segue os últimos meses, não o ano todo', () => {
    expect(detectRecurringBills(combo, TODAY).bills[0]).toMatchObject({ typicalDay: 30, typicalCents: 24_000, steady: true, accountId: 'banco' });
  });

  it('um mês fora da curva não tira a conta da pergunta', () => {
    const energy = monthly('DA LUZ', 'Energia', [['2026-08-10', 5_200], ['2026-09-10', 5_000], ['2026-10-12', 4_900], ['2026-11-10', 13_000], ['2026-12-10', 4_900]]);
    expect(ask({ transactions: energy })).toEqual(['Luz']);
  });
});

describe('conta já cadastrada com outro nome', () => {
  const [bill] = detectRecurringBills(combo, TODAY).bills;
  const [pay] = detectRecurringBills(school, TODAY).bills;
  it('reconhece o nome dentro do cadastrado', () => {
    expect(isBillTracked(bill!, [task({ description: 'Combo Vivaz (internet e TV)' })])).toBe(true);
    expect(isBillTracked(bill!, [task({ description: 'Vivazes' })])).toBe(false);
  });
  it('reconhece a mesma categoria com o mesmo valor', () => {
    expect(isBillTracked(pay!, [task({ description: 'Escola', category: 'Mensalidade escolar', value: 900 })])).toBe(true);
    expect(isBillTracked(pay!, [task({ description: 'Escola', category: 'Mensalidade escolar', value: 800 })])).toBe(false);
    expect(isBillTracked(pay!, [task({ description: 'Escola', category: 'Educação', value: 900 })])).toBe(false);
  });
  it('duas contas de mesmo valor e categoria não ficam cobertas por um cadastro só', () => {
    const twin = monthly('PIX QRS SICRANO', 'Mensalidade escolar', every(27, 90_000));
    const same = { category: 'Mensalidade escolar', value: 900 };
    const left = (tasks: RecurringTask[]) => ask({ transactions: [...school, ...twin], tasks });
    expect(left([task({ ...same, description: 'Escola do Fulano' })])).toEqual(['Sicrano']);
    expect(left([task({ ...same, description: 'Escola' })])).toHaveLength(1);
    expect(left([task({ ...same, id: 'a', description: 'Escola A' }), task({ ...same, id: 'b', description: 'Escola B' })])).toEqual([]);
  });
  it('a conta oculta não toma o cadastro da outra de mesmo valor', () => {
    const later = monthly('PIX QRS SICRANO', 'Mensalidade escolar', every(29, 90_000));
    const tasks = [task({ description: 'Escola', category: 'Mensalidade escolar', value: 900 })];
    for (const label of ['PIX QRS FULANO', 'PIX QRS SICRANO']) {
      const { key } = detectRecurringBills([...school, ...later], TODAY).bills.find(b => b.label === label)!;
      expect(ask({ transactions: [...school, ...later], tasks, hiddenKeys: [key] })).toEqual([]);
    }
  });
  it('conta anual, avulsa, encerrada ou pausada não cobre a mensal', () => {
    const same = { description: 'Escola', category: 'Mensalidade escolar', value: 900 };
    expect(isBillTracked(pay!, [task({ ...same, frequency: 'anual' })])).toBe(false);
    expect(isBillTracked(pay!, [task({ ...same, startDate: '2027-01-15', endDate: '2027-01-15' })])).toBe(false);
    expect(isBillTracked(pay!, [task({ ...same, endDate: '2026-06-30' })])).toBe(false);
    expect(isBillTracked(pay!, [task({ ...same, endDate: '2026-12-27' })])).toBe(false);
    // Paga no último dia do cadastro: a conta acabou, não volta para a pergunta.
    expect(isBillTracked(pay!, [task({ ...same, endDate: '2026-12-28' })])).toBe(true);
    expect(isBillTracked(pay!, [task({ ...same, active: false })])).toBe(false);
  });
});

describe('Mudar antes', () => {
  it('trocar só o nome mantém o dia 31 num mês curto', async () => {
    const onSave = vi.fn().mockResolvedValue('id');
    render(<BillForm categories={['Outros']} accounts={[]} cards={[]} onDone={vi.fn()} onSave={onSave}
      initial={{ description: 'Vivaz', value: 240, category: 'Outros', type: 'saida', frequency: 'mensal', dueDay: 31, startDate: '2027-02-28', active: true }} />);
    fireEvent.change(screen.getByLabelText('Nome da conta'), { target: { value: 'Combo Vivaz' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salvar conta' })); });
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ description: 'Combo Vivaz', dueDay: 31, startDate: '2027-02-28' }));
    fireEvent.change(screen.getByLabelText('Primeiro vencimento'), { target: { value: '2027-02-10' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salvar conta' })); });
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ dueDay: 10 }));
  });
});

describe('BillSuggestions', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 10) });
    addRecurring.mockReset().mockResolvedValue('task-1');
    removeRecurring.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());
  const show = (transactions = all, status: 'ready' | 'loading' = 'ready') => {
    const onHidden = vi.fn();
    const onOpenDebts = vi.fn();
    render(<BillSuggestions uid="u" accounts={[]} hidden={[]} onHidden={onHidden} onChanged={vi.fn().mockResolvedValue(undefined)} onOpenDebts={onOpenDebts}
      sources={{ status, tasks: [], debts: [debt], cards: [], transactions }} />);
    return { onHidden, onOpenDebts };
  };
  const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

  it('não pergunta sem o histórico inteiro', () => {
    show(all, 'loading');
    expect(screen.queryByTestId('pergunta-conta')).not.toBeInTheDocument();
  });

  it('cadastra com um toque, sem lançar sozinha, passa à próxima e desfaz', async () => {
    show([...combo, ...monthly('DA AGUA', 'Água', every(20, 9_000))]);
    expect(screen.getByRole('heading', { name: 'Cadastrar Vivaz em Contas a pagar?' })).toBeInTheDocument();
    expect(addRecurring).not.toHaveBeenCalled();
    await click('Cadastrar');
    expect(addRecurring).toHaveBeenCalledWith(expect.objectContaining({
      description: 'Vivaz', value: 240, category: 'Celular e internet', frequency: 'mensal', dueDay: 30, startDate: '2027-01-30',
      accountId: 'banco', autoPost: false,
    }));
    expect(screen.getByRole('status')).toHaveTextContent('Vivaz está em Contas a pagar. Próximo vencimento: 30/01');
    expect(screen.getByRole('heading', { name: 'Cadastrar Agua em Contas a pagar?' })).toBeInTheDocument();
    await click('Desfazer');
    expect(removeRecurring).toHaveBeenCalledWith('task-1');
    expect(screen.getByRole('heading', { name: 'Cadastrar Vivaz em Contas a pagar?' })).toBeInTheDocument();
  });

  it('falha ao gravar mantém a pergunta', async () => {
    addRecurring.mockRejectedValue(new Error('x'));
    show(combo);
    await click('Cadastrar');
    expect(screen.getByRole('alert')).toHaveTextContent('Nada foi gravado');
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  it('Agora não adia, Não é conta oculta e É uma dívida abre Dívidas', async () => {
    const { onHidden, onOpenDebts } = show([...combo, ...school]);
    await click('É uma dívida');
    expect(onOpenDebts).toHaveBeenCalled();
    await click('Agora não');
    expect(screen.getByRole('heading', { name: /Vivaz/ })).toBeInTheDocument();
    expect(Object.values(JSON.parse(localStorage.getItem('quantum_bills_ask_later')!))).toEqual(['2027-01-30']);
    await click('Não é conta');
    expect(onHidden).toHaveBeenCalledWith([detectRecurringBills(combo, TODAY).bills[0]!.key]);
  });
});
