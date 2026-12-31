# Testes E2E (Playwright)

Os testes abrem o app de produção (`vite build`) no navegador, contra um Supabase
local descartável com as migrations do repositório. Não usam Docker, projeto
vinculado, segredo nem dado real.

## Rodar

```bash
npx playwright install chromium           # só na primeira vez
bash e2e/local-supabase/start.sh          # sobe o banco (cerca de 12 s depois do primeiro download)
npm run test:e2e
bash e2e/local-supabase/start.sh stop     # para e apaga
```

- Um arquivo só: `npm run test:e2e -- e2e/tests/05-goals-panel.spec.ts`
- Modo interativo: `npm run test:e2e:ui`. Relatório: `npm run test:e2e:report`
- Para usar um Chromium já instalado: `QF_CHROMIUM=/caminho/do/chromium`

## Como funciona

- `helpers/app.ts`: cada teste recebe uma conta nova (`account`), já com login e
  autenticador confirmados, e a apaga no fim. `account.seedTransactions(...)`,
  `account.seedAccount(...)` e `account.rows(...)` gravam e conferem o banco.
- `mockAi(page, resposta)` responde no lugar da função `quantum-ai`. Nenhum teste
  chama um provedor de IA.
- `helpers/stack.ts` lê o endereço do banco local e recusa qualquer outro.
- `helpers/onboarding.ts` fecha o assistente de primeira experiência.

## O que cobre

| Onde | O quê |
|---|---|
| `tests/` | telas e fluxos: lançamentos, filtros, CSV e PDF, metas, agente com confirmação, celular, exportar e restaurar, contas a pagar, dívidas, isolamento entre contas, remuneração, compras, IR e largura de todas as telas |
| `local-supabase/mfa.mjs`, `mfa-ui.mjs` | inscrição e login com autenticador |
| `local-supabase/core-flow.mjs` | criar, importar e excluir, e histórico com 20 mil lançamentos |

`tests/` roda no job "E2E Tests (Playwright)" de `ci.yml`; `local-supabase/*.mjs`, em
`supabase-mfa-local.yml`.
