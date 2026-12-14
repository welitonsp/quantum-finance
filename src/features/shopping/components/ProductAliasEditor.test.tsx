import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ProductAliasEditor from './ProductAliasEditor';
import { classifyProduct } from '../lib/productIdentity';
import type { ProductAliasMemory } from '../hooks/useProductAliasMemory';
import type { ProductAliasEvent } from '../lib/productAlias';

const identity = classifyProduct({ description: 'ARRZ 1KG', issuerCnpj: '11222333000181', fiscalCode: 'ABC' });

function memory(record = vi.fn<(event: ProductAliasEvent) => Promise<void>>().mockResolvedValue(undefined)): ProductAliasMemory {
  return { enabled: true, ready: true, loading: false, aliases: [], record, refresh: vi.fn().mockResolvedValue(true) };
}

describe('ProductAliasEditor', () => {
  it('exige confirmação explícita e mantém escopo do emitente por padrão', async () => {
    const m = memory();
    render(<ProductAliasEditor identity={identity} memory={m} />);
    expect(m.record).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar família / categoria' }));
    fireEvent.change(screen.getByLabelText('Família'), { target: { value: 'Arroz' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'Mercearia' } });
    expect(m.record).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e guardar classificação' }));
    await waitFor(() => expect(m.record).toHaveBeenCalledTimes(1));
    expect(m.record).toHaveBeenCalledWith(expect.objectContaining({
      scope: 'issuer', issuer_cnpj: '11222333000181', fiscal_code: 'ABC',
      category: 'Mercearia', family: 'Arroz', event_type: 'confirm',
    }));
  });

  it('repete exatamente a mesma requisição quando a gravação é incerta', async () => {
    const record = vi.fn<(event: ProductAliasEvent) => Promise<void>>()
      .mockRejectedValueOnce(new Error('resposta perdida')).mockResolvedValueOnce(undefined);
    const m = memory(record);
    render(<ProductAliasEditor identity={identity} memory={m} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar família / categoria' }));
    fireEvent.change(screen.getByLabelText('Família'), { target: { value: 'Arroz' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'Mercearia' } });
    fireEvent.change(screen.getByLabelText('Escopo da memória'), { target: { value: 'description' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e guardar classificação' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar e guardar classificação' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e guardar classificação' }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(2));
    expect(record.mock.calls[0]?.[0]).toEqual(record.mock.calls[1]?.[0]);
    expect(record.mock.calls[1]?.[0]).toMatchObject({ scope: 'description', issuer_cnpj: null, fiscal_code: null });
  });

  it('não oferece gravação com a funcionalidade desativada', () => {
    render(<ProductAliasEditor identity={identity} memory={{ ...memory(), enabled: false }} />);
    expect(screen.queryByRole('button', { name: 'Confirmar família / categoria' })).not.toBeInTheDocument();
  });
});
