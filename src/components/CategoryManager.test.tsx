import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CategoryManager from './CategoryManager';
import type { UserCategory } from '../shared/schemas/categorySchemas';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toast }));

const cat = (id: string, name: string, isDefault = false): UserCategory => ({
  id, uid: 'u1', name, normalizedName: name.toLowerCase(), type: 'saida',
  color: '#64748b', isDefault, isActive: true,
});

const categories = [cat('d1', 'Diversos', true), cat('d2', 'Transporte', true), cat('c1', 'Academia'), cat('c2', 'Mercado')];
const moved = { transactions: 3, recurring: 0, rules: 0, challenges: 0, budgets: 0 };

function setup(over: Partial<React.ComponentProps<typeof CategoryManager>> = {}) {
  const props = {
    categories,
    loading: false,
    addCategory: vi.fn().mockResolvedValue(cat('c9', 'Pets')),
    renameCategory: vi.fn().mockResolvedValue(moved),
    deleteCategory: vi.fn().mockResolvedValue(moved),
    onBusyChange: vi.fn(),
    ...over,
  };
  render(<CategoryManager {...props} />);
  return props;
}

beforeEach(() => vi.clearAllMocks());

describe('CategoryManager', () => {
  it('lista só as categorias do usuário com ações; padrão ficam travadas', () => {
    setup();
    const list = screen.getByTestId('custom-categories');
    expect(within(list).getByText('Academia')).toBeInTheDocument();
    expect(within(list).queryByText('Diversos')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Renomear Academia' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Renomear Diversos' })).not.toBeInTheDocument();
    expect(within(screen.getByTestId('default-categories')).getByText('Diversos')).toBeInTheDocument();
  });

  it('cria categoria com o tipo escolhido', async () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText('Nome da nova categoria'), { target: { value: 'Pets' } });
    fireEvent.change(screen.getByLabelText('Tipo da nova categoria'), { target: { value: 'ambos' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar' }));
    await waitFor(() => expect(props.addCategory).toHaveBeenCalledWith('Pets', 'ambos', 'outros'));
    expect(toast.success).toHaveBeenCalledWith('Categoria criada.');
  });

  it('renomeia e informa quantos lançamentos mudaram', async () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Renomear Academia' }));
    fireEvent.change(screen.getByLabelText('Novo nome para Academia'), { target: { value: 'Ginástica' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(props.renameCategory).toHaveBeenCalledWith('c1', 'Ginástica'));
    expect(toast.success).toHaveBeenCalledWith('Categoria renomeada. 3 lançamentos atualizados.');
    expect(props.onBusyChange).toHaveBeenCalledWith(true);
    expect(props.onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it('Escape cancela a edição sem fechar o modal (preventDefault)', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Renomear Academia' }));
    const input = screen.getByLabelText('Novo nome para Academia');
    const notPrevented = fireEvent.keyDown(input, { key: 'Escape' });
    expect(notPrevented).toBe(false);
    expect(screen.queryByLabelText('Novo nome para Academia')).not.toBeInTheDocument();
  });

  it('excluir pede o destino (Diversos por padrão) e move os lançamentos', async () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Mercado' }));
    const select = screen.getByLabelText(/Para onde mover os lançamentos de/);
    expect(select).toHaveValue('Diversos');
    expect(within(select).queryByText('Mercado')).not.toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'Academia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir e mover' }));
    await waitFor(() => expect(props.deleteCategory).toHaveBeenCalledWith('c2', 'Academia'));
    expect(toast.success).toHaveBeenCalledWith('Categoria excluída. 3 lançamentos atualizados.');
  });

  it('erro do servidor aparece e mantém a tela', async () => {
    setup({ deleteCategory: vi.fn().mockRejectedValue(new Error('Não foi possível excluir a categoria.')) });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Mercado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Excluir e mover' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Não foi possível excluir a categoria.'));
    expect(screen.getByRole('button', { name: 'Excluir e mover' })).toBeInTheDocument();
  });
});
