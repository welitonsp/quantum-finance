import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RecurringTask, CreditCardWithMetrics } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import type { LoanDebt } from '../remuneracao/payrollLoans';
import { savePayrollPref } from '../remuneracao/payrollPayDay';
import CalendarPage from './CalendarPage';

const fixtures = vi.hoisted(() => ({
  tasks: [] as RecurringTask[], cards: [] as CreditCardWithMetrics[], goals: [] as {id:string; name:string; deadline:string; targetCents:Centavos}[],
  debts: [] as LoanDebt[], payrolls: [] as {source:string;label:string;reference:string;net:Centavos}[],
}));
vi.mock('../../hooks/useRecurring', () => ({ useRecurring: () => ({ recurringTasks: fixtures.tasks }) }));
vi.mock('../../hooks/useCreditCards', () => ({ useCreditCards: () => ({ cards: fixtures.cards }) }));
vi.mock('../../hooks/useGoals', () => ({ useGoals: () => ({ goals: fixtures.goals }) }));
vi.mock('../../hooks/useDebts', () => ({ useDebts: () => ({ debts: fixtures.debts }) }));
vi.mock('../remuneracao/usePayrollReference', () => ({ usePayrollReference: (_uid: string, enabled: boolean) => ({ status: enabled ? 'ready' : 'unavailable', payrolls: enabled ? fixtures.payrolls : [] }) }));
const task = (id: string, description: string, dueDay: number, extra: Partial<RecurringTask> = {}): RecurringTask => ({
  id, description, dueDay, type:'saida', active:true, category:'Moradia', value:120, value_cents:12000 as Centavos, ...extra,
});
const dayButton = (day: number) => screen.getByRole('button', { name: new RegExp('^'+ day +' de ') });
const clickDay = (day: number) => fireEvent.click(dayButton(day));
beforeEach(() => {
  vi.useFakeTimers({ toFake:['Date'], now:new Date('2027-01-01T12:00:00') });
  localStorage.clear(); fixtures.tasks=[]; fixtures.cards=[]; fixtures.goals=[]; fixtures.debts=[]; fixtures.payrolls=[];
});
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });
it('QA-03: nome com data e eventos, seleção acessível por teclado, hoje e mudança de mês', async () => {
  const user = userEvent.setup();
  fixtures.tasks=[task('a','Internet sintética',15)];
  render(<CalendarPage uid="qa" />);
  const today = screen.getByRole('button',{name:'1 de janeiro de 2027, nenhum evento'});
  expect(today).toHaveAttribute('aria-current', 'date');
  const due = screen.getByRole('button',{name:'15 de janeiro de 2027, 1 evento'});
  expect(due).toHaveAttribute('aria-pressed','true');
  const other = screen.getByRole('button',{name:'16 de janeiro de 2027, nenhum evento'});
  other.focus();
  await user.keyboard('{Enter}');
  expect(other).toHaveAttribute('aria-pressed','true');
  expect(due).toHaveAttribute('aria-pressed','false');
  expect(other).toHaveFocus();
  await user.keyboard(' ');
  expect(other).toHaveAttribute('aria-pressed','false');
  fireEvent.click(screen.getByRole('button',{name:'Próximo mês'}));
  expect(screen.getByRole('button',{name:'15 de fevereiro de 2027, 1 evento'})).toHaveAttribute('aria-pressed','false');
  expect(screen.getByRole('button',{name:'1 de fevereiro de 2027, nenhum evento'})).not.toHaveAttribute('aria-current');
});
it('foco do próximo vencimento, navegação e retorno, só ocorrências vigentes', () => {
  fixtures.tasks=[task('a','Internet sintética',5),task('b','Conta antiga',2,{endDate:'2026-12-31'}),task('c','Desativada',3,{active:false})];
  render(<CalendarPage uid="qa" />);
  expect(screen.getByText('Internet sintética, 05/01')).toBeInTheDocument();
  expect(screen.getByText('05/01/2027')).toBeInTheDocument();
  expect(screen.getByText('Internet sintética',{exact:true})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Próximo mês'}));
  expect(screen.getByRole('heading',{name:'Fevereiro 2027'})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Ir para o dia'}));
  expect(screen.getByText('05/01/2027')).toBeInTheDocument();
});
it('dia 31 limita ao fim de fevereiro e anual só aparece na competência correta', () => {
  fixtures.tasks=[task('a','Conta fim do mês',31),task('b','IPVA sintético',28,{frequency:'anual',dueMonth:2})];
  render(<CalendarPage uid="qa" />);
  fireEvent.click(screen.getByRole('button',{name:'Próximo mês'}));
  clickDay(28);
  expect(screen.getByText('28/02/2027')).toBeInTheDocument();
  expect(screen.getByText('Conta fim do mês',{exact:true})).toBeInTheDocument();
  expect(screen.getByText('IPVA sintético',{exact:true})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Próximo mês'})); clickDay(31);
  expect(screen.getByText('31/03/2027')).toBeInTheDocument();
  expect(screen.getByText('Conta fim do mês',{exact:true})).toBeInTheDocument();
  expect(screen.queryByText('IPVA sintético',{exact:true})).not.toBeInTheDocument();
});
it('receita fixa e prazo de meta sem duplicar folha de pagamento', () => {
  fixtures.tasks=[task('s','Salário sintético',10,{type:'entrada',category:'Salário',value_cents:500000 as Centavos})];
  fixtures.goals=[{id:'g',name:'Meta sintética',deadline:'2027-01-10',targetCents:100000 as Centavos}];
  fixtures.payrolls=[{source:'p',label:'Fonte',reference:'2026-12',net:500000 as Centavos}];
  savePayrollPref('qa','Fonte','conta',10);
  render(<CalendarPage uid="qa" />);
  clickDay(10);
  expect(screen.getByText('2 eventos')).toBeInTheDocument();
  expect(screen.getByText('Salário sintético')).toBeInTheDocument();
  expect(screen.getByText('Meta sintética')).toBeInTheDocument();
  expect(screen.queryByText(/Salário previsto · Fonte/)).not.toBeInTheDocument();
});
it('folha prevista e término de consignado aparecem na data correta', () => {
  fixtures.payrolls=[{source:'p',label:'Fonte',reference:'2026-12',net:500000 as Centavos}];
  savePayrollPref('qa','Fonte','conta',10);
  fixtures.debts=[{id:'d',active:true,category:'emprestimo',name:'Consignado (rubrica 123456)',startDate:'2026-12-01',installments:2,paidInstallments:1,dueDayOfMonth:10} as LoanDebt];
  render(<CalendarPage uid="qa" />);
  clickDay(10);
  expect(screen.getByText(/Salário previsto · Fonte/)).toBeInTheDocument();
  expect(screen.getByText('Última parcela prevista · Consignado')).toBeInTheDocument();
  expect(screen.getByText('2 eventos')).toBeInTheDocument();
});
it('sem dados não inventa vencimento e informa dia sem eventos', () => {
  render(<CalendarPage uid="qa" />);
  expect(screen.queryByText(/Próximo vencimento:/)).not.toBeInTheDocument();
  expect(screen.getByText('Nenhum evento neste dia.')).toBeInTheDocument();
  expect(screen.getByText('01/01/2027')).toBeInTheDocument();
});
it('cartões: vencimento pago não é o próximo; fechamento distinto e cartão inativo excluído', () => {
  fixtures.cards=[
    {id:'c1',name:'Aurora',active:true,closingDay:28,dueDay:5} as CreditCardWithMetrics,
    {id:'c2',name:'Inativo',active:false,closingDay:28,dueDay:5} as CreditCardWithMetrics,
  ];
  render(<CalendarPage uid="qa" transactions={[
    {id:'p',type:'saida',category:'Outros',description:'Pagamento fictício',value_cents:10000 as Centavos,date:'2026-12-30',cardId:'c1',paidInvoiceMonth:'2026-11'},
  ]} />);
  expect(screen.getByText('Fatura Aurora, 05/02')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Mês anterior'})); clickDay(5);
  expect(screen.getByText('Fatura Aurora (paga)')).toBeInTheDocument();
  expect(screen.queryByText(/Inativo/)).not.toBeInTheDocument();
  clickDay(28);
  expect(screen.getByText('Fechamento Aurora')).toBeInTheDocument();
});
