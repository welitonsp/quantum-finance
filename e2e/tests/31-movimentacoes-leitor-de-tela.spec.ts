import type { Page } from '@playwright/test';
import { expect, monthDate, test } from '../helpers/app';

/**
 * O que um leitor de tela recebe em Movimentações: nomes, papéis, anúncios e o
 * caminho do foco, só com o teclado. A leitura em voz alta (VoiceOver, NVDA)
 * depende de um aparelho e não é coberta aqui.
 */
async function open(page: Page) {
  await page.goto('/');
  const item = page.getByRole('navigation', { name: 'Módulos do sistema' }).getByRole('button', { name: 'Movimentações', exact: true });
  await item.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Movimentações' })).toBeVisible();
}

test('percorre a lista, busca, edita, vê o histórico e apaga só com o teclado', async ({ page, account }) => {
  test.setTimeout(60_000);
  await account.seedTransactions([
    { description: 'Padaria fictícia', value_cents: 1250, date: monthDate(1) },
    { description: 'Salário fictício', value_cents: 500000, date: monthDate(1), type: 'entrada' },
    { description: 'Mercado fictício', value_cents: 8990, date: monthDate(2) },
  ]);
  await open(page);
  const main = page.getByRole('main');

  // Título da seção, um título por dia e uma lista por dia.
  await expect(main.getByRole('heading', { level: 2, name: 'Lançamentos' })).toBeAttached();
  await expect(main.getByRole('heading', { level: 3 })).toHaveCount(2);
  const row = main.getByRole('listitem').filter({ hasText: 'Padaria fictícia' });
  await expect(row).toContainText('Saída de');
  await expect(main.getByRole('listitem').filter({ hasText: 'Salário fictício' })).toContainText('Entrada de');

  // Busca: a quantidade encontrada e os totais são anunciados.
  await page.keyboard.press('Alt+f');
  await page.keyboard.type('padaria');
  await expect(main.locator('[aria-live="polite"]').filter({
    hasText: /^1 lançamento encontrado\. Entradas R\$\s0,00 · Saídas R\$\s12,50 · Resultado -R\$\s12,50$/,
  })).toHaveCount(1);

  // Histórico: abre com foco dentro, Tab não escapa, Esc devolve o foco.
  const history = row.getByRole('button', { name: 'Ver histórico da movimentação Padaria fictícia' });
  await history.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Histórico da movimentação' });
  await expect(drawer.getByRole('button', { name: 'Fechar histórico da movimentação' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(drawer.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(history).toBeFocused();

  // Edição: janela com nome, campos com rótulo, foco preso e devolvido.
  const edit = row.getByRole('button', { name: 'Editar movimentação Padaria fictícia' });
  await edit.focus();
  await page.keyboard.press('Enter');
  const form = page.getByRole('dialog', { name: 'Editar Transação' });
  await expect(form.getByLabel('Descrição', { exact: true })).toBeFocused();
  await expect(form.getByRole('button', { name: 'Despesa' })).toHaveAttribute('aria-pressed', 'true');
  await form.getByRole('button', { name: 'Atualizar' }).focus();
  await page.keyboard.press('Tab');
  await expect(form.getByRole('button', { name: 'Fechar formulário' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(form.getByRole('button', { name: 'Atualizar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(edit).toBeFocused();

  // Exclusão: a pergunta diz o que será apagado; cancelar devolve o foco.
  const remove = row.getByRole('button', { name: 'Excluir movimentação Padaria fictícia' });
  await remove.focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('alertdialog', { name: 'Apagar registro?' });
  await expect(confirm).toHaveAccessibleDescription('"Padaria fictícia"');
  await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(remove).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(row).toHaveCount(0);
  // O botão sumiu com a linha: o foco fica no conteúdo, não no começo da página.
  await expect(main).toBeFocused();
});

test('seleção em lote anuncia a quantidade e a pergunta de exclusão recebe o foco', async ({ page, account }) => {
  await account.seedTransactions([
    { description: 'Loja A fictícia', value_cents: 100, date: monthDate(1) },
    { description: 'Loja B fictícia', value_cents: 200, date: monthDate(1) },
  ]);
  await open(page);
  const main = page.getByRole('main');
  const select = main.getByRole('button', { name: 'Selecionar movimentação Loja A fictícia' });
  await select.focus();
  await page.keyboard.press('Space');
  await expect(main.locator('[aria-live="polite"]').filter({ hasText: /^1 selecionada$/ })).toHaveCount(1);
  const remove = main.getByRole('button', { name: 'Apagar 1' });
  await remove.focus();
  await page.keyboard.press('Enter');
  const question = main.getByRole('alertdialog');
  await expect(question.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(question).toBeHidden();
  await expect(remove).toBeFocused();
});
