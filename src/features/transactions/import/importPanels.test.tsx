// QA01 — telas da importação: mapeamento manual de colunas, senha do PDF e área de soltar arquivo.
// Cabeçalhos e linhas fictícios.
import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ColumnMapper } from './ColumnMapper';
import { PasswordPanel } from './PasswordPanel';
import { DropZone } from './DropZone';
import { PreviewPanel } from './PreviewPanel';
import type { ParsedTransaction } from './importTypes';

const noMap = { dateIdx: -1, descIdx: -1, valueIdx: -1 };

describe('ColumnMapper', () => {
  const headers = ['Lançamento', 'Histórico', 'Quantia', 'Saldo'];
  const rows = [['05/01/2027', 'Mercado fictício', '-10,01', '989,99']];

  it('só aplica depois que data, descrição e valor estão escolhidos', () => {
    const onApply = vi.fn();
    render(<ColumnMapper headers={headers} previewRows={rows} autoMap={noMap} onApply={onApply} onCancel={vi.fn()} />);
    const apply = screen.getByRole('button', { name: /Aplicar Mapeamento/ });
    expect(apply).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Coluna de Data'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Coluna de Descrição'), { target: { value: '1' } });
    expect(apply).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Coluna de Valor'), { target: { value: '2' } });
    expect(apply).not.toBeDisabled();

    // Voltar uma coluna para "selecionar" bloqueia de novo.
    fireEvent.change(screen.getByLabelText('Coluna de Valor'), { target: { value: '' } });
    expect(apply).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Coluna de Valor'), { target: { value: '2' } });

    fireEvent.click(apply);
    expect(onApply).toHaveBeenCalledWith({ dateIdx: 0, descIdx: 1, valueIdx: 2 });
  });

  it('não deixa a mesma coluna servir a dois campos', () => {
    const onApply = vi.fn();
    render(<ColumnMapper headers={headers} previewRows={rows} autoMap={noMap} onApply={onApply} onCancel={vi.fn()} />);
    const apply = screen.getByRole('button', { name: /Aplicar Mapeamento/ });
    fireEvent.change(screen.getByLabelText('Coluna de Data'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Coluna de Descrição'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Coluna de Valor'), { target: { value: '0' } });
    expect(apply).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha uma coluna diferente para data, descrição e valor.');
    fireEvent.click(apply);
    expect(onApply).not.toHaveBeenCalled();

    // Valor e data repetidos também bloqueiam; separar tudo libera.
    fireEvent.change(screen.getByLabelText('Coluna de Descrição'), { target: { value: '1' } });
    expect(apply).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Coluna de Valor'), { target: { value: '2' } });
    expect(apply).not.toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(apply);
    expect(onApply).toHaveBeenCalledWith({ dateIdx: 0, descIdx: 1, valueIdx: 2 });
  });

  it('parte do que foi detectado e aceita a coluna 0 como escolha válida', () => {
    const onApply = vi.fn();
    render(<ColumnMapper headers={headers} previewRows={[]} autoMap={{ dateIdx: 0, descIdx: 1, valueIdx: 3 }} onApply={onApply} onCancel={vi.fn()} />);
    expect(screen.getByLabelText('Coluna de Data')).toHaveValue('0');
    expect(screen.getByLabelText('Coluna de Valor')).toHaveValue('3');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Aplicar Mapeamento/ }));
    expect(onApply).toHaveBeenCalledWith({ dateIdx: 0, descIdx: 1, valueIdx: 3 });
  });

  it('a sugestão automática completa o mapeamento pelos nomes das colunas', () => {
    render(<ColumnMapper headers={['Data', 'Descrição', 'Valor']} previewRows={rows} autoMap={noMap} onApply={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar sugestão de mapeamento selecionada' }));
    expect(screen.getByRole('status')).toHaveTextContent('Mapeamento sugerido aplicado. Revise antes de continuar.');
    expect(screen.getByLabelText('Coluna de Data')).toHaveValue('0');
    expect(screen.getByLabelText('Coluna de Descrição')).toHaveValue('1');
    expect(screen.getByLabelText('Coluna de Valor')).toHaveValue('2');
    expect(screen.getByRole('button', { name: /Aplicar Mapeamento/ })).not.toBeDisabled();
  });

  it('avisa quando a sugestão não acha nenhuma coluna e não mexe no que foi escolhido', () => {
    render(<ColumnMapper headers={['x', 'y', 'z']} previewRows={[]} autoMap={{ dateIdx: 2, descIdx: -1, valueIdx: -1 }} onApply={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar sugestão de mapeamento selecionada' }));
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível identificar colunas suficientes para este modelo.');
    expect(screen.getByLabelText('Coluna de Data')).toHaveValue('2');
  });

  it('com sugestão parcial pede para completar à mão', () => {
    render(<ColumnMapper headers={['Data', 'Coisa', 'Outra']} previewRows={[]} autoMap={noMap} onApply={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar sugestão de mapeamento selecionada' }));
    expect(screen.getByRole('status')).toHaveTextContent('Mapeamento parcial aplicado. Complete as colunas restantes manualmente.');
    expect(screen.getByRole('button', { name: /Aplicar Mapeamento/ })).toBeDisabled();
  });

  it('mostra a prévia e nomeia colunas sem título', () => {
    render(<ColumnMapper headers={['Data', '']} previewRows={[['05/01/2027', '10,00']]} autoMap={noMap} onApply={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText('Pré-visualização (primeiras 1 linhas)')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Col 2' })).toBeInTheDocument();
    expect(screen.getAllByRole('option', { name: 'Coluna 2' }).length).toBeGreaterThan(0);
  });

  it('cancelar não aplica nada', () => {
    const onApply = vi.fn();
    const onCancel = vi.fn();
    render(<ColumnMapper headers={headers} previewRows={[]} autoMap={{ dateIdx: 0, descIdx: 1, valueIdx: 2 }} onApply={onApply} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });
});

describe('PasswordPanel', () => {
  const file = new File(['%PDF-fixture'], 'extrato-ficticio.pdf', { type: 'application/pdf' });

  it('foca a senha, não envia vazio nem só espaços, e envia uma vez só', () => {
    const onSubmit = vi.fn();
    render(<PasswordPanel file={file} wrongPassword={false} onSubmit={onSubmit} onCancel={vi.fn()} />);
    const input = screen.getByLabelText('Senha do PDF');
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('type', 'password');
    expect(screen.getByText('extrato-ficticio.pdf')).toBeInTheDocument();

    const confirm = screen.getByRole('button', { name: 'Confirmar' });
    expect(confirm).toBeDisabled();
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'senha-ficticia' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('senha-ficticia');
    expect(screen.getByRole('button', { name: 'Verificando...' })).toBeDisabled();
  });

  it('senha errada mostra o aviso e libera nova tentativa', () => {
    const onSubmit = vi.fn();
    const { rerender } = render(<PasswordPanel file={file} wrongPassword={false} onSubmit={onSubmit} onCancel={vi.fn()} />);
    const input = screen.getByLabelText('Senha do PDF');
    fireEvent.change(input, { target: { value: 'errada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    rerender(<PasswordPanel file={file} wrongPassword onSubmit={onSubmit} onCancel={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Senha incorreta. Tente novamente.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'pdf-password-error');

    fireEvent.change(input, { target: { value: 'certa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(onSubmit).toHaveBeenLastCalledWith('certa');
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('cancelar não envia a senha', () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    render(<PasswordPanel file={file} wrongPassword={false} onSubmit={onSubmit} onCancel={onCancel} />);
    fireEvent.change(screen.getByLabelText('Senha do PDF'), { target: { value: 'qualquer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('DropZone', () => {
  const csv = new File(['data;valor'], 'extrato.csv', { type: 'text/csv' });

  function setup() {
    const onFile = vi.fn();
    const ref = createRef<HTMLInputElement>();
    render(<DropZone onFiles={([file]) => onFile(file)} fileInputRef={ref} />);
    const zone = screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' });
    return { onFile, ref, zone };
  }

  it('aceita só CSV, OFX e PDF no seletor de arquivo', () => {
    const { ref } = setup();
    expect(ref.current).toHaveAttribute('accept', '.csv,.ofx,.pdf');
  });

  it('entrega o arquivo solto e volta ao estado normal', () => {
    const { onFile, zone } = setup();
    fireEvent.dragOver(zone);
    expect(screen.getByText('Solte aqui')).toBeInTheDocument();
    expect(screen.getByText('Arquivo sobre a área de soltar. Solte para importar.')).toBeInTheDocument();
    fireEvent.drop(zone, { dataTransfer: { files: [csv] } });
    expect(onFile).toHaveBeenCalledWith(csv);
    expect(screen.getByText('Arraste o seu extrato')).toBeInTheDocument();
  });

  it('soltar sem arquivo ou sair da área não chama a importação', () => {
    const { onFile, zone } = setup();
    fireEvent.dragOver(zone);
    fireEvent.dragLeave(zone);
    expect(screen.getByText('Arraste o seu extrato')).toBeInTheDocument();
    fireEvent.drop(zone, { dataTransfer: { files: [] } });
    expect(onFile).not.toHaveBeenCalled();
  });

  it('abre o seletor por clique, Enter ou espaço, e entrega o arquivo escolhido', () => {
    const { onFile, ref, zone } = setup();
    // O clique real do input sobe até a área; aqui só contamos quantas vezes o seletor foi pedido.
    const click = vi.spyOn(ref.current!, 'click').mockImplementation(() => {});
    fireEvent.click(zone);
    fireEvent.keyDown(zone, { key: 'Enter' });
    fireEvent.keyDown(zone, { key: ' ' });
    fireEvent.keyDown(zone, { key: 'a' });
    expect(click).toHaveBeenCalledTimes(3);

    fireEvent.change(ref.current!, { target: { files: [csv] } });
    expect(onFile).toHaveBeenCalledWith(csv);
  });
});

describe('PreviewPanel — linhas iguais', () => {
  const line = (id: string, extra: Partial<ParsedTransaction> = {}) => ({
    id, description: 'Sorvete fictício', value_cents: 300, schemaVersion: 2, type: 'saida',
    category: 'Alimentação', date: '2026-07-12', source: 'pdf', ...extra,
  }) as ParsedTransaction;
  const lines = [line('a'), line('b', { _importOccurrence: 2 })];

  it('vêm marcadas quando a soma da fatura bate com o total do banco', () => {
    const onConfirm = vi.fn();
    render(<PreviewPanel transactions={lines} repeatedConfirmed onConfirm={onConfirm} onCancel={vi.fn()} />);
    expect(screen.getByRole('note')).toHaveTextContent('já vêm marcadas');
    fireEvent.click(screen.getByRole('button', { name: /Importar 2 transações/ }));
    expect(onConfirm.mock.calls[0]?.[0]).toHaveLength(2);
  });

  it('sem essa conferência, só a primeira vem marcada', () => {
    render(<PreviewPanel transactions={lines} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Importar 1 transação/ })).toBeInTheDocument();
  });
});
