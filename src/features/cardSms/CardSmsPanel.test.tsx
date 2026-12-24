import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const db = vi.hoisted(() => ({
  key: null as null | { created_at: string; last_used_at: string | null },
  inbox: [] as Array<{ id: string; body: string; received_at: string }>,
  loadError: null as null | { code: string },
  deleteError: null as null | { code: string },
  rpc: vi.fn(),
  deleted: vi.fn(),
}));
vi.mock('../../shared/api/supabase/client', () => ({
  resolveSupabaseConfig: () => ({ url: 'https://exemplo.supabase.co', anonKey: 'publica-ficticia' }),
  getSupabase: () => ({
    rpc: db.rpc,
    from: (table: string) => ({
      select: () => ({
        maybeSingle: async () => ({ data: db.key, error: db.loadError }),
        order: () => ({ limit: async () => ({ data: db.inbox, error: db.loadError }) }),
      }),
      delete: () => ({ eq: async (column: string, value: string) => { db.deleted(table, column, value); return { error: db.deleteError }; } }),
    }),
  }),
}));

import { CardSmsPanel } from './CardSmsPanel';

const KEY_ROW = { created_at: '2026-12-24T12:00:00Z', last_used_at: null };

describe('CardSmsPanel', () => {
  beforeEach(() => {
    db.key = null; db.inbox = []; db.loadError = null; db.deleteError = null;
    db.rpc.mockReset(); db.deleted.mockReset();
  });

  it('cria a chave e mostra o que colar no Atalhos', async () => {
    db.rpc.mockImplementation(async () => { db.key = KEY_ROW; return { data: 'qf_ficticia', error: null }; });
    render(<CardSmsPanel uid="u1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Criar chave' }));
    expect(await screen.findByText('qf_ficticia')).toBeInTheDocument();
    expect(screen.getByText('https://exemplo.supabase.co/rest/v1/rpc/receive_card_sms')).toBeInTheDocument();
    expect(screen.getByText('publica-ficticia')).toBeInTheDocument();
    expect(db.rpc).toHaveBeenCalledWith('create_card_sms_key');
    expect(await screen.findByText(/Nenhum SMS chegou com ela ainda/)).toBeInTheDocument();
  });

  it('com chave já criada, não mostra o segredo e pede confirmação para trocar', async () => {
    db.key = KEY_ROW;
    render(<CardSmsPanel uid="u1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar chave' }));
    expect(screen.queryByText('Sua chave (p_key)')).not.toBeInTheDocument();
    expect(db.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('cancela a chave só depois de confirmar', async () => {
    db.key = KEY_ROW;
    render(<CardSmsPanel uid="u1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar chave' }));
    expect(db.deleted).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar a chave' }));
    expect(await screen.findByRole('button', { name: 'Criar chave' })).toBeInTheDocument();
    expect(db.deleted).toHaveBeenCalledWith('card_sms_keys', 'user_id', 'u1');
  });

  it('se o cancelamento falha, avisa que a chave continua valendo', async () => {
    db.key = KEY_ROW; db.deleteError = { code: '42501' };
    render(<CardSmsPanel uid="u1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar chave' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar a chave' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ela continua valendo');
    expect(screen.getByRole('button', { name: 'Cancelar chave' })).toBeInTheDocument();
  });

  it('lista os SMS recebidos e apaga um', async () => {
    db.key = KEY_ROW;
    db.inbox = [{ id: 's1', body: 'texto um', received_at: '2026-12-24T13:00:00Z' }, { id: 's2', body: 'texto dois', received_at: '2026-12-24T12:30:00Z' }];
    render(<CardSmsPanel uid="u1" />);
    expect(await screen.findByText('texto um')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Apagar SMS/ })[0]!);
    await waitFor(() => expect(screen.queryByText('texto um')).not.toBeInTheDocument());
    expect(screen.getByText('texto dois')).toBeInTheDocument();
    expect(db.deleted).toHaveBeenCalledWith('card_sms_inbox', 'id', 's1');
  });

  it('sem conseguir ler, não oferece criar chave', async () => {
    db.loadError = { code: 'PGRST205' };
    render(<CardSmsPanel uid="u1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abrir');
    expect(screen.queryByRole('button', { name: 'Criar chave' })).not.toBeInTheDocument();
  });
});
