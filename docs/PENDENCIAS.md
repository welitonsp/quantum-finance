# Quantum Finance — Backlog Único de Pendências

> **Fonte de verdade do que está ABERTO.** Consolidado em 2026-07-14 a partir de: Auditoria Big Four (`docs/audit/AUDITORIA_BIG_FOUR_2026-07-09.md`), Auditoria Externa Independente (`docs/audit/AUDITORIA_EXTERNA_2026-07-11.md`) e Tese Extraordinária (`docs/product/QUANTUM_FINANCE_TESE_EXTRAORDINARIA_2026-07-09.md`).
> **Auditoria 360 atual:** o dossiê `docs/audit/AUDITORIA_360_SECURITY_SYSTEMS_2026-07-18.md` consolida os novos achados críticos/altos e deve ser usado como referência principal para PRs de remediação `QF-360-*`.
> Tudo que foi **concluído** sai deste arquivo (histórico em `docs/HISTORICO-FASES.md` e no git). Atualizar a cada PR que fechar um item.
>
> Status: ⬜ pendente · 🔄 em andamento · 🚧 bloqueado por decisão

---


## Retomada do projeto — 2026-12-05

**Agora:** fechar o ciclo de uso pessoal P11–P13 sem furar revisão nem CI. **Depois:** iniciar o contrato da Home “Hoje” (P14.1). Não iniciar implementação visual da Home só porque a especificação foi escrita.

**Publicado no domínio oficial:** [P10, privacidade](https://github.com/welitonsp/quantum-finance/pull/678), SHA [`d3b2f5c`](https://github.com/welitonsp/quantum-finance/commit/d3b2f5cda73c4f0eeaf09a180e9b5fa1900bed0d); ver [histórico recente](HISTORICO-FASES.md#ciclo-visual-e-uso-pessoal--2026-12-05). P10 protege Movimentações, Contas e Cartões; não é garantia de mascaramento em todo o aplicativo.

| Etapa | Status | Para concluir |
|---|---|---|
| **P11 · Lançamento rápido** [#680](https://github.com/welitonsp/quantum-finance/pull/680) | **Em revisão, não publicado.** [CI inicial aprovado](https://github.com/welitonsp/quantum-finance/actions/runs/47529927100). | Garantir que “Nova Transação” não reaproveite campos de uma edição já aberta; testar a transição, resolver a revisão, rodar CI no novo HEAD e verificar produção. |
| **P12 · Conferência mensal** [#681](https://github.com/welitonsp/quantum-finance/pull/681) | **Em validação, não publicado.** CSV repetido passou isoladamente; [CI da suíte completa falhou](https://github.com/welitonsp/quantum-finance/actions/runs/47529930145). | Isolar a criação e a contagem de documentos no emulador; provar que reimportar preserva quantidade e total, revalidar no HEAD e verificar produção. Depende de P11. |
| **P13 · Portabilidade** [#679](https://github.com/welitonsp/quantum-finance/pull/679) | **Em validação, não publicado.** Ensaio sintético restaurou o núcleo financeiro em ambiente separado; [CI da suíte completa falhou](https://github.com/welitonsp/quantum-finance/actions/runs/47529898635). | Semear os registros no usuário ativo do teste, revalidar e verificar produção. O export não recuperou o histórico interno; não equivale a backup restaurável nem certifica recuperação em produção. |
| **P14 · Home “Hoje”** | **Especificada; não implementada.** | Seguir [contrato, layout e checklist P14.1–P14.5](product/P14-HOME-HOJE.md#checklist-de-execução-e-saída): fórmulas → protótipo → teste de 5 segundos → código → homologação. |

**Como manter o registro:** antes de trabalhar, conferir o estado atual do PR e do domínio, não só a data deste texto. Em cada handoff, registrar o que mudou, o que falta, PR e SHA, teste com resultado/link e a próxima ação. Separar **em revisão**, **mesclado** e **publicado**: só encerrar após comprovar o deploy exato. Ao concluir, mover o marco para o [histórico](HISTORICO-FASES.md) e manter aqui o próximo passo. Não duplicar o backlog em outros arquivos.

**Ambiente e limites:** produção usa Supabase + Vercel; E2E com Firebase Emulator não equivale a prova no Supabase de produção. Somente dados fictícios nos testes, sem novas despesas, sem migrations em produção. Os PRs de MFA [#669](https://github.com/welitonsp/quantum-finance/pull/669) e [#671](https://github.com/welitonsp/quantum-finance/pull/671) não fazem parte deste ciclo.


## 1. Executável por agente (código, ordem sugerida)

| # | Item | Origem | Escopo | Status |
|---|------|--------|--------|--------|
| 1 | **F-12** — **FECHADO** (PRs #434–#442): 23 warnings a11y → 0, ESLint gate ativo, sidebar 7 destinos, TopTabs ARIA, focus programático. | Ext. F-12 | `src/` UI | ✅ |
| 2 | **F-13 — FECHADO (risk-based)** — pure-logic (#443) + hooks Firebase (#444) + import modules (#445) + RTL money-forms (#448) = 116 testes. RTL de componentes secundários (GoalsPanel, RecurringManager, CreditCardManager) fica como reforço opcional pós-re-auditoria. **Dossiê de re-auditoria pronto** em `docs/audit/AUDITORIA_EXTERNA_2026-07-11.md`. | Ext. F-13 | testes | ✅ |
| 3 | **F-01 follow-up — UI mirror do consent IA — FECHADO** — `useAiConsent` (realtime) + `AiConsentGate` nas 3 abas de IA e no chat flutuante, CTA para Governança/Privacidade. Follow-up menor: gate na categorização em lote do import (avaliar no L-03). | Ext. F-01 | UI | ✅ |
| 4 | **L-04 — ErrorBoundaries por feature — FECHADO** — `ErrorBoundary` extraído para componente com `label` (fallback nomeado por grupo da sidebar) e `resetKey={currentPage}` (crash numa página não trava mais a navegação; navegar recupera). Boundaries do chat/palette/settings com labels próprios. | Big Four L-04 | UI | ✅ |
| 5 | **L-03 — higiene de tipos — FECHADO** — 21 `any` → **0** (meta era <10); `@ts-ignore` já estava zerado. Tooltip do TimelineWidget tipado; casts de fixture de teste convertidos para `as unknown as T`; todos os `eslint-disable` de `no-explicit-any` removidos. Pendente de decisão de produto (fora deste item): `cardId` inerte no `TransactionForm` — ganhar UI de seleção de cartão ou remover os ramos. | Big Four L-03 | `src/` | ✅ |
| 6 | **M-01 reforço opcional de cobertura** — utils a 0% (`financialData`, `categoryRules`, `importActions`, `timingEvents`), branches soltos de `insightsEngine`; `useForecast`/workers (`parserWorker`, `pdfParser`) não são exercitáveis em jsdom (documentar exclusão ou testar via node). | Big Four M-01 | testes | ⬜ |

## 2. Owner / infra (fora do alcance de CI)

| # | Item | Origem | O que falta | Status |
|---|------|--------|-------------|--------|
| 7 | **M-03 — verificações reais em dispositivo** — MFA TOTP ponta a ponta, FCM push em background, NFC-e real por QR/colagem. Roteiro passo a passo: `docs/audit/M03_CHECKLIST_VERIFICACOES_REAIS.md`. Código/unit já verdes; falta só a prova em ambiente real. | Big Four M-03 | owner + dispositivo | ⬜ |
| 8 | **F-09 restante — proteção de custo/DoS global** — `maxInstances: 20` já aplicado (#409); faltam billing alerts, quotas de projeto e paginação de scans (console GCP/Firebase). | Ext. F-09 | owner/infra | ⬜ |
| 9 | **F-15 — observabilidade** — métricas estruturadas, SLOs e alertas de falha/custo para scheduled functions e callables (hoje jobs só logam contadores). | Ext. F-15 | infra | ⬜ |
| 10 | **L-05 — APM/tracing distribuído** — gap vs. Big Tech, explicitamente aceitável no estágio atual. Evolução: Web-Vitals RUM + budgets por rota (follow-up do F-14). | Big Four L-05 | infra | ⬜ |

## 3. Produto — sequência da Tese Extraordinária

Fase 1 (Radar de Compras) entregue (#363). Restam, em ordem:

| # | Fase | Ideia central | Status |
|---|------|---------------|--------|
| 11 | **Ação de 1 Toque** | Briefing/radar propõe ação já pronta, confirmável em 1 toque (reutiliza `ActionConfirmationSheet` + `executeAgentAction`; zero backend novo). | ⬜ próxima fase de produto |
| 12 | **Gêmeo Financeiro** | Simulador de cenários unificado (`cardProjection` + `insightsEngine` + `forecast` + recorrentes, centavos inteiros, 24 meses). | ⬜ |
| 13 | **Selo de Integridade** | Painel de verificabilidade para o usuário (rastreabilidade centavo a centavo, IA revalidada, LGPD hard-delete). | ⬜ |
| 14 | **Copiloto que Cumpre** | Compromissos verificáveis auditados no Diário de Decisões (`/decisions`). | ⬜ |

## 4. Bloqueados por decisão (NÃO iniciar sem nova decisão explícita do owner)

- 🚧 **`fetchNfce` (fetch automático SEFAZ)** — ADIADO por decisão de produto/segurança (2026-07-04). Gate SSRF pronto e testado (#355). A auditoria externa **recomendou manter** o fluxo manual/consentido.
- 🚧 **Open Finance / BACEN** — bloqueado por mTLS/orçamento.
- 🚧 **Migração automática float→`value_cents`** — segue bloqueada; diagnóstico de 2026-07-04 encontrou **zero documentos legados** em produção (pendência esvaziada na prática).

---

## Ordem de execução recomendada

1. **Itens 1–2** (F-12 restante + F-13): fecham as duas últimas pendências de código da auditoria externa — pré-requisito para pedir re-auditoria e subir a nota (6,2 → alvo ≥9).
2. **Item 7 (M-03)**: agendar com o owner — destrava o "FECHADO" da Big Four Sprint 1.
3. **Itens 3–5**: hardening incremental de UX/robustez, PRs pequenos.
4. **Item 11 (Ação de 1 Toque)**: primeira fase de produto nova — maior ROI com o que já existe.
5. **Itens 8–10**: trilha infra/observabilidade, conforme disponibilidade do owner no console.
