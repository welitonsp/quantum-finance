import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { RhnetDocument } from './readRhnetPayslip';

type ReadState =
  | { type: 'idle' }
  | { type: 'loading' }
  | { type: 'error'; message: string }
  | { type: 'ready'; document: RhnetDocument };

/** A leitura é local. Só o último pedido ainda ativo pode atualizar a tela. */
export function useRhnetReader() {
  const request = useRef(0);
  const [state, setState] = useState<ReadState>({ type: 'idle' });
  useEffect(() => () => { request.current++; }, []);

  function clear() {
    request.current++;
    setState({ type: 'idle' });
  }

  async function readFile(file: File) {
    const current = ++request.current;
    setState({ type: 'loading' });
    try {
      const reader = await import('./readRhnetPayslip');
      if (request.current !== current) return;
      try {
        const document = await reader.readRhnetDocument(file);
        if (request.current === current) setState({ type: 'ready', document });
      } catch (error) {
        if (request.current !== current) return;
        const message = error instanceof reader.RhnetReadError ? error.message : 'Não foi possível ler o PDF.';
        setState({ type: 'error', message });
      }
    } catch {
      if (request.current === current) setState({ type: 'error', message: 'Não foi possível abrir o leitor. Tente novamente.' });
    }
  }

  function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) void readFile(file);
  }

  return { state, readFile, read, clear };
}
