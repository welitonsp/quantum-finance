import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Account } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import { FlowForm, InformValueForm, NewInvestmentForm } from './InvestmentForms';

const account = { id: 'inv', name: 'CDB fictício', type: 'investimento', balance: 0, openingDate: '2026-01-10' } as unknown as Account;
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const send = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('NewInvestmentForm', () => {
  it('recusa nome vazio, valor que não é dinheiro e data futura; aceita investimento zerado', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<NewInvestmentForm onSave={onSave} />);
    send('Salvar investimento');
    expect(screen.getByRole('alert')).toHaveTextContent('Escreva o nome');
    type(/Nome do investimento/, ' CDB ');
    type(/Valor na data/, 'abc');
    send('Salvar investimento');
    expect(screen.getByRole('alert')).toHaveTextContent('valor em reais');
    type(/Valor na data/, '0,00');
    type(/^Data/, '2999-01-01');
    send('Salvar investimento');
    expect(screen.getByRole('alert')).toHaveTextContent('futuro');
    expect(onSave).not.toHaveBeenCalled();
    type(/^Data/, '2026-01-10');
    send('Salvar investimento');
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ name: 'CDB', cents: 0, date: '2026-01-10' }));
  });

  it('mostra o erro e libera o botão quando salvar falha', async () => {
    render(<NewInvestmentForm initial={{ name: 'CDB', cents: 123_456 as Centavos, date: '2026-01-10' }} onSave={() => Promise.reject(new Error('Sem conexão.'))} />);
    expect(screen.getByLabelText(/Valor na data/)).toHaveValue('1.234,56');
    send('Salvar investimento');
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão.');
    expect(screen.getByRole('button', { name: 'Salvar investimento' })).toBeEnabled();
  });
});

describe('FlowForm', () => {
  it('registra resgate em centavos e recusa zero e data anterior ao começo', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<FlowForm account={account} onSave={onSave} />);
    fireEvent.click(screen.getByLabelText('Resgatei'));
    type(/^Valor/, '0');
    send('Registrar');
    expect(screen.getByRole('alert')).toHaveTextContent('maior que zero');
    type(/^Valor/, '500,10');
    type(/^Data/, '2026-01-10');
    send('Registrar');
    expect(screen.getByRole('alert')).toHaveTextContent('10/01/2026');
    type(/^Data/, '2026-02-01');
    send('Registrar');
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('resgate', 50_010, '2026-02-01'));
  });
});

describe('InformValueForm', () => {
  const series = { points: [{ date: '2026-01-10', cents: 100_000 as Centavos }], flows: [{ date: '2026-01-20', cents: 50_000 as Centavos }] };

  it('mostra o resultado sem contar o aporte como rendimento e salva o mês', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<InformValueForm account={account} series={series as never} onSave={onSave} />);
    type(/Mês/, '2026-02');
    type(/Saldo/, '1.510,00');
    expect(screen.getByRole('status')).toHaveTextContent(/\+R\$\s10,00/);
    expect(screen.getByRole('status')).toHaveTextContent(/Aportes menos resgates nesse tempo: \+R\$\s500,00/);
    send('Salvar saldo');
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('2026-02', 151_000));
  });

  it('recusa mês anterior ao começo do investimento', () => {
    render(<InformValueForm account={account} series={series as never} onSave={vi.fn()} />);
    type(/Mês/, '2025-12');
    type(/Saldo/, '10,00');
    send('Salvar saldo');
    expect(screen.getByRole('alert')).toHaveTextContent('depois de 10/01/2026');
  });
});
