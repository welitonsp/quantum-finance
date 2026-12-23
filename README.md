# Quantum Finance Cloud

> Aplicação de gestão financeira pessoal com precisão contábil, auditoria completa e IA assistiva.

## Onde retomar o projeto

Comece pelo [checklist de retomada](docs/PENDENCIAS.md#retomada-do-projeto--2026-12-15): entregas recentes, PRs em validação e próxima etapa. Consulte o [histórico](docs/HISTORICO-FASES.md#ciclo-visual-e-uso-pessoal--2026-12-05) para marcos concluídos.

## Visão Geral

Quantum Finance é uma aplicação web voltada para pessoas físicas que precisam de controle financeiro rigoroso.
Permite importar extratos bancários de múltiplos formatos e bancos, categorizar transações automaticamente com IA,
conciliar lançamentos contra extratos com explicabilidade visual e acompanhar orçamentos, projeções e indicadores
de saúde financeira em tempo real. O modelo de dados usa centavos inteiros como fonte canônica, eliminando erros
de arredondamento e garantindo precisão bancária em todos os cálculos.

## Stack

React 19 · TypeScript · Vite · Tailwind CSS · Supabase (Postgres, Auth, Edge Functions) · Vercel · Framer Motion · Chart.js · pdfjs-dist · Gemini AI

## Features Principais

- Importação de extratos: CSV, OFX, PDF (com suporte a senha)
- Templates de mapeamento para 10+ bancos brasileiros (Nubank, Inter, Itaú, Bradesco, BB, Caixa, Santander, C6, Mercado Pago, PicPay)
- Deduplicação tricamada: fingerprint local, SHA-256 (importHash) e busca no histórico completo
- Conciliação interativa com explicabilidade (confiança, razões do match) e status persistente
- Filtros avançados: data, valor, origem, tipo, categoria, status de conciliação
- Auditoria por transação com snapshot before/after e timeline global
- Auto-categorização via Gemini AI com regras persistidas
- Orçamentos por categoria com acompanhamento mensal
- Previsão financeira Monte Carlo
- Acessibilidade WCAG 2.1 AA (focus trap, aria-live, retorno de foco, navegação por teclado)
- Segurança: login com autenticador obrigatório, isolamento por usuário com RLS no Postgres e gravações sensíveis por RPC

## Como Rodar

```bash
git clone https://github.com/welitonsp/quantum-finance.git
cd quantum-finance
npm install
npm run dev
```

Crie um arquivo `.env.local` na raiz:

```env
VITE_AUTH_PROVIDER=supabase
VITE_SUPABASE_URL="https://seu-projeto.supabase.co"
VITE_SUPABASE_ANON_KEY="sua_chave_publicavel"
```

Para um banco local descartável com as migrations do repositório, use
`bash e2e/local-supabase/start.sh`: o endereço e a chave ficam no arquivo de status que ele informa.

A chave do Gemini fica só no servidor, como segredo da função `quantum-ai` (`GEMINI_API_KEY`).
Publicação de banco, função e site: [runbook](docs/RUNBOOK-VERCEL-SUPABASE.md).

## Comandos

```bash
npm run dev          # servidor de desenvolvimento
npm run build        # build de produção
npm run typecheck    # verificação de tipos
npm run lint         # linting
npm run test         # testes unitários (watch)
npm run test -- --run  # testes unitários (one-shot)
npm run test:e2e     # testes no navegador (ver e2e/README.md)
npm run test:rules   # regras do Firestore, legado (requer Java/JDK e emulator)
```

> `npm run test:rules` requer Java instalado. Em caso de erro `Could not spawn java -version`:
> ```bash
> winget install EclipseAdoptium.Temurin.21.JDK
> ```

## Arquitetura

O projeto segue Feature-Sliced Design (FSD):

```
src/
  components/     # Componentes UI globais e de layout (Dashboard, Header, Sidebar)
  contexts/       # Contextos globais (Theme, Privacy, Navigation)
  features/       # Módulos de negócio isolados
    ai-chat/      # Chat com IA assistiva
    reports/      # Relatórios e análises
    transactions/ # Movimentações, importação, conciliação
  hooks/          # Hooks de acesso aos dados (useTransactions, useAccounts, ...)
  shared/         # Schemas Zod, serviços Supabase, parsers de arquivo, tipos centrais
  utils/          # Formatadores e motores matemáticos independentes de UI
```

Em produção, os dados passam por `src/shared/services/supabase` e `src/shared/api/supabase`. As tabelas,
as políticas RLS e as RPCs ficam em `supabase/migrations/`, com testes em `supabase/tests/`; a IA, em
`supabase/functions/quantum-ai`. O histórico de cada lançamento fica em `transaction_history`.

O código do Firebase (`functions/`, `firestore.rules`, `FirestoreService`, hooks `*Firebase`) é legado:
continua no repositório até a limpeza e não é inicializado no app publicado.

### Política de `importHash`

`importHash` é uma chave técnica de deduplicação e evidência das movimentações importadas. Ele permanece apenas na transaction importada e no id determinístico dessa transaction; não deve ser exibido na UI, logado em console, copiado para `history` nem duplicado em `audit_logs`. Logs de importação usam `txId` para rastreabilidade.

## Observabilidade, privacidade e política de logs

Quantum Finance adota política restritiva de logging para reduzir risco de vazamento de dados financeiros, identificadores, metadados de auditoria e segredos.

- Console cru é proibido em produção para `console.error`, `console.log`, `console.debug` e `console.trace`.
- `console.warn` e `console.info` só são permitidos quando protegidos por `import.meta.env.DEV` ou como exceções arquiteturais explícitas e documentadas.
- Erros técnicos de Firebase/Firestore e fluxos sensíveis devem usar `logSanitizedFirebaseError`; o objeto bruto do erro não deve ser logado.
- Nunca logar: `uid`, paths `users/{uid}`, `importHash`, payload financeiro, snapshots `before`/`after`, prompts ou respostas de IA, tokens ou secrets.
- A política preventiva é protegida por `src/__tests__/consoleLoggingPolicy.test.ts`; novas exceções exigem justificativa explícita.
- `useTransactions.ts` mantém exceção granular apenas para o log técnico conhecido: `[SyncQueue] operação descartada após tentativas`.
- Mudanças em auditoria, Firestore Rules ou transações devem preservar o Modelo A: todo UPDATE de transaction exige `_lastOpId`, `history` deve ser pareado no mesmo batch e nenhuma política de logs pode enfraquecer a integridade financeira ou a trilha de auditoria.

## Governança do Agente Financeiro

O Agente Financeiro Pessoal (FASE H) opera sob um contrato de governança normativo
(FASE H-0). Todo PR que toque o agente deve declarar conformidade com estes documentos:

- [`docs/AI_AGENT_GUARDRAILS.md`](./docs/AI_AGENT_GUARDRAILS.md) — regra-mãe
  **"LLM narra; motores puros calculam"**, classificação consulta/simulação/ação,
  confirmação humana e dados sensíveis P0.
- [`docs/AI_TOOL_ROUTER.md`](./docs/AI_TOOL_ROUTER.md) — fluxo
  intenção → ferramenta → motor → renderizador → resposta; intenções permitidas;
  tool registry read-only.
- [`docs/AI_RESPONSE_CONTRACT.md`](./docs/AI_RESPONSE_CONTRACT.md) — estrutura de resposta
  e placeholders/pipes (`|brl`, `|pct`, `|date`, `|mes`); proíbe número final literal do LLM.
- [`docs/AI_DECISION_JOURNAL.md`](./docs/AI_DECISION_JOURNAL.md) — coleção
  `users/{uid}/decisions` para auditoria de decisões mediadas por IA.

Princípios inegociáveis:

- Nenhum valor financeiro final é calculado pelo LLM — sempre vem de motor puro/hook/serviço.
- Ferramentas da v1 são read-only (consulta e simulação); nenhuma ação executa sem
  `ActionProposal` validada por Zod `.strict()` + confirmação humana explícita.
- PII mascarada (`maskPII`) antes de qualquer envio ao LLM; chave Gemini só no backend.

## Firebase App Check (legado)

> Vale só para o build antigo com Firebase. O app publicado usa Supabase.

Quantum Finance usa Firebase App Check com reCAPTCHA v3 para proteger os endpoints do Firebase contra abusos.

Estado atual:
- Todas as Cloud Functions callable usam `enforceAppCheck` e `consumeAppCheckToken` por meio de `ENFORCE_APP_CHECK = process.env.FUNCTIONS_EMULATOR !== 'true'`.
- Em produção, App Check e replay protection ficam habilitados.
- Sob o Functions Emulator, o enforcement fica desabilitado para permitir desenvolvimento local e E2E sem token real.
- Callables de IA como `chatWithQuantumAI`, `generateAuditReport`, `categorizeTransactionsBatch` e `executeAgentAction` seguem protegidas em produção.

| Variável | Visibilidade | Uso |
|---|---|---|
| `VITE_RECAPTCHA_SITE_KEY` | Pública | Necessária para o bundle emitir tokens App Check |
| `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` | **Sensível** | Apenas DEV/preview controlado; nunca commitar valor real |
| `VITE_USE_EMULATOR` | Pública | Quando `true`, pula App Check e conecta Functions Emulator |

App Check é ignorado quando `VITE_USE_EMULATOR=true`, em testes, ou quando `VITE_RECAPTCHA_SITE_KEY` não está definido. O bundle só emite tokens quando a site key está configurada.

Para ambientes de preview ou DEV fora do emulador, manter estratégia operacional explícita:
- configurar `VITE_RECAPTCHA_SITE_KEY` no ambiente que deve emitir token;
- registrar domínios autorizados de forma controlada no Firebase/App Check;
- usar `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` apenas em DEV ou preview controlado, sem commitar valor real;
- evitar wildcard amplo ou domínio genérico inseguro para previews efêmeros.

## Licença

MIT
