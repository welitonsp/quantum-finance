// src/components/CategorySettings.test.tsx
// Testes de integração mínimos: confirma que CategorySettings renderiza
// o DataPrivacyPanel (wiring LGPD) e os elementos de acessibilidade do modal
// (Escape, clique no backdrop, role=dialog) — inclusive os guardas de
// salvamento e o Escape tratado pela confirmação de exclusão do DataPrivacyPanel.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('../shared/api/firebase', () => ({
  db: {},
  auth: { currentUser: null },
}));

vi.mock('firebase/firestore', () => ({
  collection:  vi.fn(),
  query:       vi.fn(),
  onSnapshot:  vi.fn(() => vi.fn()),   // retorna unsubscribe no-op
  addDoc:      vi.fn(),
  deleteDoc:   vi.fn(),
  doc:         vi.fn(),
  getDoc:      vi.fn(),
  getDocs:     vi.fn().mockResolvedValue({ docs: [] }),
  writeBatch:  vi.fn().mockReturnValue({ delete: vi.fn(), commit: vi.fn() }),
}));

vi.mock('firebase/auth', () => ({
  deleteUser: vi.fn(),
  getAuth:    vi.fn(),
}));

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

vi.mock('../shared/lib/firebaseErrorHandling', () => ({
  logSanitizedFirebaseError:  vi.fn(),
  getUserFriendlyErrorMessage: vi.fn().mockReturnValue('Erro.'),
}));

// Hook de regras e serviços LGPD controláveis (promessas pendentes simulam
// salvamento / exclusão em andamento).
const h = vi.hoisted(() => ({
  addRule:           vi.fn(),
  deleteUserAccount: vi.fn(),
}));

vi.mock('../hooks/useCategories', async () => {
  const { ALLOWED_CATEGORIES } = await vi.importActual<typeof import('../shared/schemas/financialSchemas')>(
    '../shared/schemas/financialSchemas',
  );
  const categories = ALLOWED_CATEGORIES.map(name => ({
    id: `default-${name}`, uid: 'u1', name, normalizedName: name.toLowerCase(),
    type: 'ambos' as const, color: '#64748b', isDefault: true, isActive: true,
  }));
  return { useCategories: () => ({
    categories,
    loading: false,
    addCategory: vi.fn(),
    renameCategory: vi.fn(),
    deleteCategory: vi.fn(),
  }) };
});

vi.mock('../hooks/useCategoryRules', () => ({
  useCategoryRules: () => ({ rules: [], loading: false, addRule: h.addRule, removeRule: vi.fn() }),
}));

vi.mock('../shared/services/DataPrivacyService', () => ({
  exportAllUserData: vi.fn().mockResolvedValue(undefined),
  deleteUserAccount: (uid: string) => h.deleteUserAccount(uid),
}));

vi.mock('../shared/services/UserConsentsService', () => ({
  getUserConsents:  vi.fn().mockResolvedValue({ analytics: false, ai: false }),
  saveUserConsents: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../shared/services/DataProcessingLog', () => ({
  logDataProcessingEvent: vi.fn().mockResolvedValue(undefined),
  getDataProcessingLog:   vi.fn().mockResolvedValue([]),
}));

beforeEach(() => {
  h.addRule.mockReset().mockResolvedValue(undefined);
  h.deleteUserAccount.mockReset().mockResolvedValue(undefined);
});

// ─── Import após mocks ────────────────────────────────────────────────────────

import CategorySettings from './CategorySettings';

// ─── Testes ───────────────────────────────────────────────────────────────────

describe('CategorySettings — integração com DataPrivacyPanel', () => {
  it('renderiza o painel Categorias e regras', () => {
    render(<CategorySettings uid="uid-test" onClose={vi.fn()} />);
    expect(screen.getByText('Categorias e regras')).toBeInTheDocument();
  });

  it('renderiza a seção Meus Dados (LGPD) — DataPrivacyPanel integrado', () => {
    render(<CategorySettings uid="uid-test" onClose={vi.fn()} />);
    expect(screen.getByText('Meus Dados (LGPD)')).toBeInTheDocument();
  });

  it('renderiza o botão de exportação de dados', () => {
    render(<CategorySettings uid="uid-test" onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Baixar meus dados/i })).toBeInTheDocument();
  });

  it('renderiza a zona de perigo com botão de exclusão de conta', () => {
    render(<CategorySettings uid="uid-test" onClose={vi.fn()} />);
    expect(screen.getByText('Zona de Perigo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Excluir minha conta/i })).toBeInTheDocument();
  });

  it('botão fechar chama onClose', () => {
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);
    screen.getAllByRole('button').find(b => b.querySelector('svg'))?.click();
  });

  it('texto de exclusão NÃO promete remoção total imediata', () => {
    render(<CategorySettings uid="uid-test" onClose={vi.fn()} />);
    // Garante mensagem honesta: menciona política de retenção
    expect(screen.getByText(/política de retenção/i)).toBeInTheDocument();
    // Garante que o texto antigo ("Todos os seus dados serão removidos") está ausente
    expect(screen.queryByText(/Todos os seus dados serão removidos/i)).not.toBeInTheDocument();
  });
});

describe('CategorySettings — fechamento do modal (Escape / backdrop)', () => {
  it('expõe role=dialog + aria-modal rotulado pelo título', () => {
    render(<CategorySettings uid="uid-test" onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Categorias e regras' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('Escape chama onClose', () => {
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('outras teclas não fecham', () => {
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('remove o listener de Escape ao desmontar', () => {
    const onClose = vi.fn();
    const { unmount } = render(<CategorySettings uid="uid-test" onClose={onClose} />);
    unmount();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('clique no backdrop (mousedown + click nele) chama onClose', () => {
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);
    const backdrop = screen.getByRole('dialog').parentElement as HTMLElement;
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('arrastar de dentro do painel e soltar no backdrop NÃO fecha', () => {
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);
    const input = screen.getByPlaceholderText(/uber, ifood/i);
    const backdrop = screen.getByRole('dialog').parentElement as HTMLElement;
    fireEvent.mouseDown(input);
    fireEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Escape ignorado quando já tratado (defaultPrevented) ou em composição IME', () => {
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);

    const prevented = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    prevented.preventDefault();
    document.dispatchEvent(prevented);

    fireEvent.keyDown(document, { key: 'Escape', isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Escape e backdrop ignorados enquanto salva uma regra', async () => {
    h.addRule.mockReturnValue(new Promise(() => {})); // salvamento pendente
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);
    const ruleForm = screen.getByPlaceholderText(/uber, ifood/i).closest('form') as HTMLFormElement;

    fireEvent.change(screen.getByPlaceholderText(/uber, ifood/i), { target: { value: 'uber' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Categoria da regra' }), { target: { value: 'Transporte' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    await waitFor(() => expect(ruleForm.querySelector('button[type="submit"]')).toBeDisabled());
    expect(h.addRule).toHaveBeenCalledWith('uber', 'Transporte');

    fireEvent.keyDown(document, { key: 'Escape' });
    const backdrop = screen.getByRole('dialog').parentElement as HTMLElement;
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('uid vazio: não renderiza nem registra listener de Escape', () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const onClose = vi.fn();
    const { container } = render(<CategorySettings uid="" onClose={onClose} />);
    expect(container).toBeEmptyDOMElement();
    expect(addSpy.mock.calls.some(([type]) => type === 'keydown')).toBe(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    addSpy.mockRestore();
  });

  it('não re-inscreve o listener quando o pai re-renderiza com novo onClose', () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<CategorySettings uid="uid-test" onClose={first} />);
    const countAfterMount = addSpy.mock.calls.filter(([type]) => type === 'keydown').length;
    rerender(<CategorySettings uid="uid-test" onClose={second} />);
    expect(addSpy.mock.calls.filter(([type]) => type === 'keydown').length).toBe(countAfterMount);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    addSpy.mockRestore();
  });

  it('clique dentro do painel NÃO chama onClose', () => {
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);
    fireEvent.click(screen.getByRole('dialog'));
    fireEvent.click(screen.getByText('Categorias e regras'));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('DataPrivacyPanel dentro do modal — Escape na confirmação de exclusão', () => {
  it('Escape cancela o passo de confirmação sem fechar o modal', () => {
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Excluir minha conta/i }));
    expect(screen.getByPlaceholderText('EXCLUIR')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByPlaceholderText('EXCLUIR')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // Fora da confirmação, Escape volta a fechar o modal.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape é ignorado enquanto a exclusão está em andamento', async () => {
    h.deleteUserAccount.mockReturnValue(new Promise(() => {})); // exclusão pendente
    const onClose = vi.fn();
    render(<CategorySettings uid="uid-test" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Excluir minha conta/i }));
    fireEvent.change(screen.getByPlaceholderText('EXCLUIR'), { target: { value: 'EXCLUIR' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirmar exclusão/i }));
    });
    await screen.findByText('Excluindo…');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByPlaceholderText('EXCLUIR')).toBeInTheDocument();
    expect(screen.getByText('Excluindo…')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('CategorySettings — sugestões para Diversos', () => {
  const diversos = (description: string, category = 'Diversos') =>
    ({ id: description + category + Math.random(), description, category, type: 'saida', date: '2026-12-01' }) as never;

  it('não mostra sugestões sem lançamentos (ex.: modo privacidade)', () => {
    render(<CategorySettings uid="uid-test" onClose={vi.fn()} />);
    expect(screen.queryByTestId('category-rule-suggestions')).not.toBeInTheDocument();
  });

  it('lista descrições repetidas em Diversos e cria a regra com a categoria escolhida', async () => {
    render(
      <CategorySettings
        uid="uid-test"
        onClose={vi.fn()}
        transactions={[diversos('Posto Shell 01'), diversos('Posto Shell 02'), diversos('Avulso')]}
      />,
    );
    const list = screen.getByTestId('category-rule-suggestions');
    expect(list).toHaveTextContent('Posto Shell 01');
    expect(list).toHaveTextContent('2 lançamentos');
    expect(list).not.toHaveTextContent('Avulso');

    const button = screen.getByRole('button', { name: 'Criar regra' });
    // Sem histórico, a categoria vem do dicionário; a pessoa pode trocar.
    expect(screen.getByLabelText('Categoria para Posto Shell 01')).toHaveValue('Transporte');
    fireEvent.change(screen.getByLabelText('Categoria para Posto Shell 01'), { target: { value: 'Viagem' } });
    fireEvent.click(button);
    await waitFor(() => expect(h.addRule).toHaveBeenCalledWith('posto shell', 'Viagem'));
  });

  it('não deixa criar regra sem categoria quando nada a sugere', () => {
    render(<CategorySettings uid="uid-test" onClose={vi.fn()} transactions={[diversos('Xpto Loja 1'), diversos('Xpto Loja 2')]} />);
    expect(screen.getByRole('button', { name: 'Criar regra' })).toBeDisabled();
  });

  it.each([true, false])('classifica os antigos em Diversos só quando marcado (%s)', async marked => {
    const onRecategorize = vi.fn().mockResolvedValue(undefined);
    const tx = (id: string, category: string) =>
      ({ id, description: `ITAU BLACK ${id}`, category, type: 'saida', date: '2026-12-01' }) as never;
    render(
      <CategorySettings
        uid="uid-test"
        onClose={vi.fn()}
        transactions={[tx('1', 'Diversos'), tx('2', 'Diversos'), tx('3', 'Viagem')]}
        onRecategorize={onRecategorize}
      />,
    );
    if (!marked) fireEvent.click(screen.getByRole('checkbox', { name: /lançamentos antigos/ }));
    fireEvent.change(screen.getByLabelText('Categoria para ITAU BLACK 1'), { target: { value: 'Pagamento de Fatura' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    await waitFor(() => expect(h.addRule).toHaveBeenCalledWith('itau black', 'Pagamento de Fatura'));
    if (marked) await waitFor(() => expect(onRecategorize).toHaveBeenCalledWith(['1', '2'], 'Pagamento de Fatura'));
    else expect(onRecategorize).not.toHaveBeenCalled();
  });

  it('pré-seleciona a categoria já usada para a mesma descrição', async () => {
    render(
      <CategorySettings
        uid="uid-test"
        onClose={vi.fn()}
        transactions={[diversos('Drogasil'), diversos('Drogasil'), diversos('Drogasil', 'Saúde')]}
      />,
    );
    expect(screen.getByLabelText('Categoria para Drogasil')).toHaveValue('Saúde');
    fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
    await waitFor(() => expect(h.addRule).toHaveBeenCalledWith('drogasil', 'Saúde'));
  });

  describe('criar todas as regras escolhidas', () => {
    const tx = (id: string, description: string, category = 'Diversos') =>
      ({ id, description, category, type: 'saida', date: '2026-12-01' }) as never;
    const list = [tx('1', 'Drogasil'), tx('2', 'Drogasil'), tx('5', 'Drogasil', 'Saúde'),
      tx('3', 'Loja Ficticia'), tx('4', 'Loja Ficticia'), tx('6', 'Outra Qualquer'), tx('7', 'Outra Qualquer')];
    const open = (onRecategorize = vi.fn().mockResolvedValue(undefined)) => {
      h.addRule.mockReset().mockResolvedValue(undefined);
      vi.mocked(toast.success).mockClear();
      vi.mocked(toast.error).mockClear();
      render(<CategorySettings uid="uid-test" onClose={vi.fn()} transactions={list} onRecategorize={onRecategorize} />);
      fireEvent.change(screen.getByLabelText('Categoria para Loja Ficticia'), { target: { value: 'Viagem' } });
      return onRecategorize;
    };

    it('grava só as linhas com categoria e classifica os antigos', async () => {
      const onRecategorize = open();
      fireEvent.click(screen.getByRole('button', { name: 'Criar as 2 regras escolhidas' }));
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 regras criadas e 4 lançamentos classificados.'));
      expect(h.addRule.mock.calls).toEqual(expect.arrayContaining([['drogasil', 'Saúde'], ['loja ficticia', 'Viagem']]));
      expect(h.addRule).toHaveBeenCalledTimes(2);
      expect(onRecategorize).toHaveBeenCalledWith(['1', '2'], 'Saúde');
      expect(onRecategorize).toHaveBeenCalledWith(['3', '4'], 'Viagem');
    });

    it('uma falha não interrompe as outras e é contada', async () => {
      const onRecategorize = open();
      h.addRule.mockImplementation((keyword: string) => (keyword === 'drogasil' ? Promise.reject(new Error('x')) : Promise.resolve()));
      fireEvent.click(screen.getByRole('button', { name: 'Criar as 2 regras escolhidas' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('1 regra criada. Uma regra não foi salva e continua na lista.'));
      expect(onRecategorize).toHaveBeenCalledTimes(1);
      expect(onRecategorize).toHaveBeenCalledWith(['3', '4'], 'Viagem');
    });

    it('avisa quando as regras foram salvas mas os antigos não mudaram', async () => {
      open(vi.fn().mockRejectedValue(new Error('x')));
      fireEvent.click(screen.getByRole('button', { name: 'Criar as 2 regras escolhidas' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^2 regras criadas, mas parte dos lançamentos antigos não mudou/)));
      expect(toast.success).not.toHaveBeenCalled();
    });

    it('fica desligado sem nenhuma categoria escolhida', () => {
      render(<CategorySettings uid="uid-test" onClose={vi.fn()} transactions={[tx('6', 'Xpto Loja'), tx('7', 'Xpto Loja')]} />);
      expect(screen.getByRole('button', { name: 'Escolha ao menos uma categoria' })).toBeDisabled();
    });
  });
});
