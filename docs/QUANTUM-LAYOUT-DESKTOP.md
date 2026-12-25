# Quantum Finance: largura das telas

Pedido do dono (24/12/2026): em nenhuma parte do sistema os cartões ficam numa coluna estreita com espaço vazio dos lados. Vale no celular, no notebook e no computador.

## Regra

1. **A tela não tem largura máxima.** Nada de `max-w-*` com `mx-auto` no bloco da página. A margem é só a do `AppShell`.
2. **Sobrou largura, distribua em colunas** em vez de só esticar:

| Caso | Use |
|---|---|
| Cartões do mesmo tipo, em quantidade variável (cartões, dívidas, orçamentos) | classe `quantum-fill-row`: cabem quantos a largura permitir e os da última linha crescem até a borda. `[--fill-min:17rem]` muda a menor largura |
| Blocos diferentes, de alturas diferentes (Gastos, Contas a pagar) | `ModuleColumns` com dois `ModuleColumn` (`ModuleLayout.tsx`): duas colunas a partir de 1.024 px, terminando na mesma altura. Coluna sem cartão some |
| Quantidade fixa de blocos | `grid` com exatamente esse número de colunas |

3. **`max-w-*` continua valendo** em janelas (diálogos), parágrafos e textos cortados com reticências.

Não resolver com zoom nem com escala global. Tabela larga rola dentro do próprio cartão; a página nunca rola para o lado.

## Testes que impedem a volta do problema

- `src/__tests__/pageWidthPolicy.test.ts`: recusa largura máxima com centralização no código.
- `e2e/tests/28-largura-das-telas.spec.ts`: abre todas as telas em 390, 1.366 e 1.920 px, com dados fictícios, e mede o espaço vazio ao lado dos cartões, as colunas vazias e o conteúdo cortado. **Tela nova entra na lista `PAGES`.** Para ver as imagens: `QF_SHOTS=/tmp/telas npm run test:e2e -- e2e/tests/28-largura-das-telas.spec.ts`.
