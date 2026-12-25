import toast from 'react-hot-toast';

/** Aviso que fica na tela até a pessoa atualizar. */
export function showUpdateNotice(reload: () => void): void {
  toast(
    <span className="flex items-center gap-3 text-sm">
      Há uma versão nova do Quantum Finance.
      <button type="button" onClick={reload} className="min-h-11 font-semibold text-quantum-accent">Atualizar</button>
    </span>,
    { id: 'versao-nova', duration: Infinity },
  );
}
