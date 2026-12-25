/**
 * H0.1c · Esconder valores com um toque.
 *
 * A máscara age só no que está desenhado na página: textos e rótulos que têm
 * dinheiro viram «R$ ••••» antes de o navegador pintar. Estado, cálculos,
 * arquivos exportados e o que vai para o banco nunca passam por aqui, e por isso
 * não há risco de um «••••» ser gravado. Como vale para a página inteira, uma
 * tela, janela ou aviso novo já nasce coberto.
 *
 * Campos de formulário guardam o valor real (senão ele seria perdido ao salvar)
 * e são escondidos por CSS em index.css, com `VALUES_HIDDEN_ATTR`.
 */

const HIDDEN = '••••';
export const VALUES_HIDDEN_ATTR = 'data-values-hidden';
/** Campo em que a pessoa digitou: continua legível para ela conferir. */
export const TYPED_ATTR = 'data-value-typed';

const NOT_PERCENT = '(?!\\d|\\s?%)';
// Sem lookbehind: Safari anterior ao 16.4 não abre o app com ele.
const MONEY = new RegExp([
  // R$ 1.234,56 · R$ -50 · R$ 1,5 mil
  'R\\$\\s*[-−+]?\\s*\\d+(?:[.,]\\d+)*(?:\\s*(?:mil|mi|bi|milhão|milhões|bilhão|bilhões|k|M)(?!\\p{L}))?',
  // 1.200 reais · 2 mil reais
  '\\d+(?:[.,]\\d+)*\\s*(?:(?:mil|milhão|milhões)\\s+(?:de\\s+)?)?reais(?!\\p{L})',
  // 1.234,56 sem o símbolo (tabelas). Percentual fica de fora.
  `\\d+(?:\\.\\d{3})*,\\d{2,3}${NOT_PERCENT}`,
  // 1234.56 (dicas de gráfico). Data 24.12.2026 fica de fora.
  '\\d+\\.\\d{2}(?![\\d.,/]|\\s?%)',
].join('|'), 'gu');

const maskOf = (match: string) => (match.startsWith('R$') ? `R$ ${HIDDEN}` : HIDDEN);

export const maskMoney = (text: string): string => text.replace(MONEY, maskOf);

const ATTRIBUTES = ['aria-label', 'aria-valuetext', 'aria-description', 'title', 'alt', 'placeholder'];
// «0,00» num campo vazio é exemplo de formato; escondido, pareceria um valor preenchido.
const isEmptyExample = (name: string, text: string) => name === 'placeholder' && !/[1-9]/.test(text);
// O texto inicial de um <textarea> é o conteúdo dele, não um rótulo.
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA']);

interface Masked { original: string; masked: string }

/** Liga a máscara em `root` e devolve a função que mostra tudo de novo. */
export function hideValues(root: HTMLElement): () => void {
  const texts = new WeakMap<Text, Masked>();
  const attributes = new WeakMap<Element, Map<string, Masked>>();

  // Se o React trocou o texto, o que está no nó é o novo original.
  const originalText = (node: Text) => {
    const saved = texts.get(node);
    return saved && saved.masked === node.data ? saved.original : node.data;
  };

  const write = (node: Text, original: string, masked: string) => {
    if (masked === original) texts.delete(node);
    else texts.set(node, { original, masked });
    if (node.data !== masked) node.data = masked;
  };

  // `R$ {valor}` vira dois nós de texto vizinhos: a busca é na sequência inteira.
  const maskText = (node: Text) => {
    if (node.parentElement && SKIP.has(node.parentElement.tagName)) return;
    let first = node;
    while (first.previousSibling instanceof Text) first = first.previousSibling;
    const run: Text[] = [];
    for (let n: Node | null = first; n instanceof Text; n = n.nextSibling) run.push(n);

    const originals = run.map(originalText);
    const matches = [...originals.join('').matchAll(MONEY)]
      .map(m => ({ start: m.index, end: m.index + m[0].length, mask: maskOf(m[0]) }));
    let offset = 0;
    run.forEach((n, i) => {
      const original = originals[i]!;
      const nodeStart = offset;
      const nodeEnd = offset + original.length;
      offset = nodeEnd;
      let masked = '';
      let cursor = nodeStart;
      for (const { start, end, mask } of matches) {
        if (end <= nodeStart || start >= nodeEnd) continue;
        masked += original.slice(cursor - nodeStart, Math.max(start, nodeStart) - nodeStart);
        if (start >= nodeStart) masked += mask;
        cursor = Math.min(end, nodeEnd);
      }
      masked += original.slice(cursor - nodeStart);
      write(n, original, masked);
    });
  };

  const maskAttribute = (el: Element, name: string) => {
    const current = el.getAttribute(name);
    const saved = attributes.get(el)?.get(name);
    if (current === null || current === saved?.masked) return;
    const masked = isEmptyExample(name, current) ? current : maskMoney(current);
    if (masked === current) { attributes.get(el)?.delete(name); return; }
    if (!attributes.has(el)) attributes.set(el, new Map());
    attributes.get(el)!.set(name, { original: current, masked });
    el.setAttribute(name, masked);
  };

  const walk = (node: Node, onText: (t: Text) => void, onElement: (e: Element) => void) => {
    if (node instanceof Text) { onText(node); return; }
    if (!(node instanceof Element)) return;
    onElement(node);
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (n instanceof Text) onText(n); else onElement(n as Element);
    }
  };
  const maskElement = (el: Element) => ATTRIBUTES.forEach(name => maskAttribute(el, name));

  // O observador roda antes da pintura: o valor novo não chega a piscar na tela.
  const observer = new MutationObserver(records => {
    for (const { type, target, attributeName, addedNodes, removedNodes } of records) {
      if (type === 'characterData') maskText(target as Text);
      else if (type === 'attributes') maskAttribute(target as Element, attributeName!);
      else {
        addedNodes.forEach(n => walk(n, maskText, maskElement));
        // Sem um vizinho, o resto da sequência pode ter mudado de sentido.
        if (removedNodes.length > 0) target.childNodes.forEach(n => { if (n instanceof Text) maskText(n); });
      }
    }
    observer.takeRecords(); // descarta só as mudanças feitas aqui
  });

  const onInput = ({ target }: Event) => {
    if (target instanceof HTMLInputElement) target.setAttribute(TYPED_ATTR, '');
  };

  root.setAttribute(VALUES_HIDDEN_ATTR, '');
  walk(root, maskText, maskElement);
  observer.observe(root, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES,
  });
  root.addEventListener('input', onInput, true);

  return () => {
    observer.disconnect();
    root.removeEventListener('input', onInput, true);
    root.removeAttribute(VALUES_HIDDEN_ATTR);
    walk(root, node => {
      const saved = texts.get(node);
      if (saved && saved.masked === node.data) node.data = saved.original;
    }, el => {
      el.removeAttribute(TYPED_ATTR);
      attributes.get(el)?.forEach(({ original, masked }, name) => {
        if (el.getAttribute(name) === masked) el.setAttribute(name, original);
      });
    });
  };
}
