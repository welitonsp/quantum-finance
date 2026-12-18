import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import TagInput from './TagInput';
import { addTags, MAX_TAGS, normalizeTag, removeTag, visibleTags } from './tagUtils';

describe('tagUtils', () => {
  it('limpa o texto: tira #, espaços e põe em minúsculas', () => {
    expect(normalizeTag('  #Viagem   de   Férias ')).toBe('viagem de férias');
  });

  it('corta etiquetas compridas em 32 caracteres', () => {
    expect(normalizeTag('a'.repeat(50))).toHaveLength(32);
  });

  it('acrescenta várias separadas por vírgula, sem repetir', () => {
    const r = addTags(['carro'], 'Carro, viagem, , #isento');
    expect(r).toEqual({ ok: true, tags: ['carro', 'viagem', 'isento'] });
  });

  it('avisa quando a etiqueta já existe ou está vazia', () => {
    expect(addTags(['carro'], 'CARRO')).toMatchObject({ ok: false, reason: 'duplicate' });
    expect(addTags([], '  ,  ')).toMatchObject({ ok: false, reason: 'empty' });
  });

  it('não passa do limite de etiquetas', () => {
    const cheia = Array.from({ length: MAX_TAGS }, (_, i) => `t${i}`);
    expect(addTags(cheia, 'nova')).toMatchObject({ ok: false, reason: 'full', tags: cheia });
  });

  it('não tira nem mostra a etiqueta que o app usa na folha', () => {
    expect(removeTag(['folha-liquido', 'carro'], 'folha-liquido')).toEqual(['folha-liquido', 'carro']);
    expect(removeTag(['folha-liquido', 'carro'], 'carro')).toEqual(['folha-liquido']);
    expect(visibleTags(['folha-liquido', 'carro'])).toEqual(['carro']);
    expect(visibleTags(undefined)).toEqual([]);
  });
});

describe('TagInput', () => {
  it('acrescenta com Enter e limpa o campo', () => {
    const onChange = vi.fn();
    render(<TagInput tags={[]} onChange={onChange} />);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Viagem' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(['viagem']);
  });

  it('acrescenta ao digitar vírgula', () => {
    const onChange = vi.fn();
    render(<TagInput tags={['carro']} onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'oficina,' } });
    expect(onChange).toHaveBeenCalledWith(['carro', 'oficina']);
  });

  it('tira uma etiqueta pelo botão', () => {
    const onChange = vi.fn();
    render(<TagInput tags={['carro', 'viagem']} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tirar etiqueta carro' }));
    expect(onChange).toHaveBeenCalledWith(['viagem']);
  });

  it('não oferece tirar a etiqueta do sistema', () => {
    render(<TagInput tags={['folha-liquido']} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Tirar etiqueta/ })).toBeNull();
  });

  it('avisa quando a etiqueta já está no lançamento', () => {
    const onChange = vi.fn();
    render(<TagInput tags={['carro']} onChange={onChange} />);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'carro' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Essa etiqueta já está no lançamento.')).toBeTruthy();
  });

  it('Backspace no campo vazio tira a última etiqueta', () => {
    const onChange = vi.fn();
    render(<TagInput tags={['carro', 'viagem']} onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Backspace' });
    expect(onChange).toHaveBeenCalledWith(['carro']);
  });
});
