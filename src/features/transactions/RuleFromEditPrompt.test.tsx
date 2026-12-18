import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import RuleFromEditPrompt from './RuleFromEditPrompt';
import { MAX_KEYWORD_LENGTH, ruleOfferFromEdit, similarTransactions, type RuleOffer } from './ruleFromEdit';
import type { Transaction } from '../../shared/types/transaction';

function tx(id: string, description: string, category: string, extra: Partial<Transaction> = {}): Transaction {
  return { id, description, category, type: 'saida', date: '2026-12-01', ...extra };
}

const edited = tx('e1', 'POSTO SHELL 123', 'Diversos');

describe('ruleOfferFromEdit', () => {
  it('oferece regra quando a categoria muda', () => {
    expect(ruleOfferFromEdit(edited, { category: 'Transporte' }, [])).toEqual({
      keyword: 'posto shell',
      category: 'Transporte',
      example: 'POSTO SHELL 123',
      editedId: 'e1',
    });
  });

  it('não oferece se a categoria não mudou', () => {
    expect(ruleOfferFromEdit(edited, { category: 'Diversos', description: 'Outro texto' }, [])).toBeNull();
    expect(ruleOfferFromEdit(edited, {}, [])).toBeNull();
  });

  it('não oferece para transferência nem para texto genérico de banco', () => {
    expect(ruleOfferFromEdit({ ...edited, type: 'transferencia' }, { category: 'Transporte' }, [])).toBeNull();
    expect(ruleOfferFromEdit(tx('p', 'PIX ENVIADO', 'Diversos'), { category: 'Lazer' }, [])).toBeNull();
  });

  it('usa a descrição nova quando ela também foi editada', () => {
    expect(ruleOfferFromEdit(edited, { category: 'Transporte', description: 'Ipiranga Centro' }, [])?.keyword)
      .toBe('ipiranga centro');
  });

  it('pula regra igual já gravada e troca regra do mesmo texto com outra categoria', () => {
    const same = { id: 'r1', keyword: 'posto shell', category: 'Transporte' };
    expect(ruleOfferFromEdit(edited, { category: 'Transporte' }, [same])).toBeNull();
    const other = { ...same, category: 'Diversos' };
    expect(ruleOfferFromEdit(edited, { category: 'Transporte' }, [other])?.replacesRule).toEqual(other);
  });
});

describe('limite de 80 letras da regra', () => {
  it('corta o texto oferecido em 80 letras sem partir palavra', () => {
    const long = Array.from({ length: 20 }, (_, i) => `loja${String.fromCharCode(97 + i)}`).join(' ');
    const offer = ruleOfferFromEdit(tx('l', long, 'Diversos'), { category: 'Lazer' }, []);
    expect(offer).not.toBeNull();
    expect(offer!.keyword.length).toBeLessThanOrEqual(MAX_KEYWORD_LENGTH);
    expect(long.startsWith(offer!.keyword)).toBe(true);
    expect(long.charAt(offer!.keyword.length)).toBe(' ');
  });

  it('não deixa digitar além do limite', () => {
    const offer: RuleOffer = { keyword: 'posto shell', category: 'Transporte', example: 'POSTO SHELL', editedId: 'e1' };
    render(<RuleFromEditPrompt offer={offer} transactions={[]} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByLabelText('Texto que a regra procura')).toHaveAttribute('maxLength', String(MAX_KEYWORD_LENGTH));
  });
});

describe('similarTransactions', () => {
  const list = [
    edited,
    tx('a', 'Posto Shell 77', 'Diversos'),
    tx('b', 'POSTO SHELL', 'Transporte'),
    tx('c', 'Posto Shell', 'Diversos', { isDeleted: true }),
    tx('d', 'Posto Shell', 'Diversos', { type: 'transferencia' }),
    tx('e', 'Mercado', 'Diversos'),
  ];

  it('acha só os ativos de outra categoria que a regra pegaria, sem o editado', () => {
    expect(similarTransactions(list, 'posto shell', 'Transporte', 'e1').map(t => t.id)).toEqual(['a']);
  });

  it('texto curto não acha nada', () => {
    expect(similarTransactions(list, 'po', 'Transporte')).toEqual([]);
  });
});

describe('RuleFromEditPrompt', () => {
  const offer: RuleOffer = { keyword: 'posto shell', category: 'Transporte', example: 'POSTO SHELL 123', editedId: 'e1' };
  const list = [edited, tx('a', 'Posto Shell 77', 'Diversos'), tx('b', 'Posto Shell BR', 'Lazer')];

  it('cria só a regra quando a caixa dos antigos fica desmarcada', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    const onClose = vi.fn();
    render(<RuleFromEditPrompt offer={offer} transactions={list} onConfirm={onConfirm} onClose={onClose} />);
    expect(screen.getByText(/Também mudar 2 lançamentos parecidos/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onConfirm).toHaveBeenCalledWith({ keyword: 'posto shell', category: 'Transporte', replaceRuleIds: [], ruleExists: false, applyToIds: [] });
  });

  it('muda os antigos quando a pessoa marca a caixa', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    render(<RuleFromEditPrompt offer={offer} transactions={list} onConfirm={onConfirm} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(
      { keyword: 'posto shell', category: 'Transporte', replaceRuleIds: [], ruleExists: false, applyToIds: ['a', 'b'] },
    ));
  });

  it('aceita texto mais curto e recusa texto genérico', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    render(<RuleFromEditPrompt offer={offer} transactions={list} onConfirm={onConfirm} onClose={vi.fn()} />);
    const input = screen.getByLabelText('Texto que a regra procura');
    fireEvent.change(input, { target: { value: 'pix' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('pelo menos 3 letras');
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'Shell' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(
      { keyword: 'shell', category: 'Transporte', replaceRuleIds: [], ruleExists: false, applyToIds: [] },
    ));
  });

  it('mostra o erro e não fecha quando a gravação falha', async () => {
    const onConfirm = vi.fn(() => Promise.reject(new Error('Não foi possível salvar a regra.')));
    const onClose = vi.fn();
    render(<RuleFromEditPrompt offer={offer} transactions={list} onConfirm={onConfirm} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar a regra.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('avisa quando troca uma regra antiga do mesmo texto', () => {
    render(
      <RuleFromEditPrompt
        offer={{ ...offer, replacesRule: { id: 'r1', keyword: 'posto shell', category: 'Diversos' } }}
        transactions={list} onConfirm={vi.fn()} onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/troca a regra que mandava “posto shell” para Diversos/)).toBeInTheDocument();
  });

  it('confere o texto encurtado contra as regras gravadas', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    render(
      <RuleFromEditPrompt
        offer={offer} transactions={list} onConfirm={onConfirm} onClose={vi.fn()}
        rules={[{ id: 'r9', keyword: 'Shell', category: 'Diversos' }]}
      />,
    );
    fireEvent.change(screen.getByLabelText('Texto que a regra procura'), { target: { value: 'shell' } });
    expect(screen.getByText(/troca a regra que mandava “Shell” para Diversos/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(
      { keyword: 'shell', category: 'Transporte', replaceRuleIds: ['r9'], ruleExists: false, applyToIds: [] },
    ));
  });

  it('não grava outra regra igual quando o texto editado já tem essa categoria', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    render(
      <RuleFromEditPrompt
        offer={offer} transactions={list} onConfirm={onConfirm} onClose={vi.fn()}
        rules={[{ id: 'r8', keyword: 'shell', category: 'Transporte' }]}
      />,
    );
    fireEvent.change(screen.getByLabelText('Texto que a regra procura'), { target: { value: 'shell' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(
      { keyword: 'shell', category: 'Transporte', replaceRuleIds: [], ruleExists: true, applyToIds: [] },
    ));
  });
});
