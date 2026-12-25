import { useEffect, type RefObject } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Foco de uma janela aberta: o Tab circula dentro dela e, ao fechar, o foco
 * volta ao botão que a abriu (ou ao conteúdo da página, se ele não existe mais).
 * Chame antes dos efeitos que movem o foco para dentro da janela.
 */
export function useDialogFocus(panel: RefObject<HTMLElement | null>, open = true): void {
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = panel.current;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !element) return;
      const items = Array.from(element.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter(item => item.tabIndex >= 0 && !item.closest('[inert], [hidden]'));
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === element)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    element?.addEventListener('keydown', onKeyDown);

    return () => {
      element?.removeEventListener('keydown', onKeyDown);
      const active = document.activeElement;
      // Outra janela (ou a própria pessoa) já levou o foco: não puxar de volta.
      if (active && active !== document.body && !element?.contains(active)) return;
      if (opener?.isConnected && opener !== document.body) opener.focus();
      else document.querySelector<HTMLElement>('main')?.focus();
    };
  }, [panel, open]);
}
