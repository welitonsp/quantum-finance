# Quantum Finance — Backlog Único de Pendências

> **Fonte de verdade do que está ABERTO.** Consolidado em 2026-07-14 a partir de: Auditoria Big Four (`docs/audit/AUDITORIA_BIG_FOUR_2026-07-09.md`), Auditoria Externa Independente (`docs/audit/AUDITORIA_EXTERNA_2026-07-11.md`) e Tese Extraordinária (`docs/product/QUANTUM_FINANCE_TESE_EXTRAORDINARIA_2026-07-09.md`).
> **Auditoria 360 atual:** o dossiê `docs/audit/AUDITORIA_360_SECURITY_SYSTEMS_2026-07-18.md` consolida os novos achados críticos/altos e deve ser usado como referência principal para PRs de remediação `QF-360-*`.
> Tudo que foi **concluído** sai deste arquivo (histórico em `docs/HISTORICO-FASES.md` e no git). Atualizar a cada PR que fechar um item.
>
> Status: ⬜ pendente · 🔄 em andamento · 🚧 bloqueado por decisão

---


## Retomada do projeto — 2026-12-09

**Agora:** manter as correções de integridade validadas no GitHub e no domínio oficial. A frente ativa é validar as fontes do Gêmeo Financeiro já existente antes de ampliar os cenários. Movimentações preserva páginas abertas durante a atualização ([#763 publicado](https://github.com/welitonsp/quantum-finance/pull/763)). A Ação de 1 Toque tem [privacidade na prévia (#764)](https://github.com/welitonsp/quantum-finance/pull/764), [aviso de vínculo pendente (#765)](https://github.com/welitonsp/quantum-finance/pull/765) e [reenvio sem nova chave na mesma prévia (#766 publicado)](https://github.com/welitonsp/quantum-finance/pull/766).

**Pausados:** revisão da Home “Hoje”, backup real e migrations no banco hospedado. O MFA obrigatório no banco continua sem homologação hospedada; retomar somente com os critérios do [runbook de implantação](security/MFA_OBRIGATORIO_2026-12-07.md) e em janela autorizada. A Home atual permanece em produção. P10 protege Movimentações, Contas e Cartões, não todo o aplicativo.

| Etapa | Estado | Próxima ação e critério |
|---|---|---|
| **P14.3 · Compreensão** [protocolo](product/P14.3-TESTE-CINCO-SEGUNDOS.md) | Protocolo escrito; teste humano ainda não realizado. | Com leitura de cinco segundos, atingir 80% de acerto nas três perguntas, separadamente no celular e no desktop. Registrar amostra e contagens. |
| **P14.4 · Integração de dados** [#685](https://github.com/welitonsp/quantum-finance/pull/685) | Adaptador defensivo integrado em `96720f6`, com 16 testes, mas desconectado. Conferência manual em Contas [#689](https://github.com/welitonsp/quantum-finance/pull/689) mesclada e validada com dados fictícios em Supabase isolado. A proteção da projeção de faturas foi integrada no [#695](https://github.com/welitonsp/quantum-finance/pull/695), sem ativação da Home. | Comprovar na aplicação a fonte do saldo em aberto reconhecido pelo emissor, o vínculo explícito por cartão/competência e a cobertura de saldos liquidados, reservas e bloqueios. Nunca usar saldo de abertura ou limite de crédito como prova de caixa ou quitação; sem cobertura suficiente, não mostrar projeção. |
| **P14.5 · Homologação e publicação** | Não iniciada; sem nova Home no domínio oficial. | [Especificação e condições de saída](product/P14-HOME-HOJE.md#checklist-de-execução-e-saída): fechar dados, compreensão, privacidade, acessibilidade, desempenho e regressões; comparar o SHA publicado com o esperado. |

**Bases integradas:** [contrato e fórmulas](product/P14.1-CONTRATO-DADOS-HOME.md) e [protótipo sintético](product/prototypes/p14-hoje.html). Integração na `main` não significa ativação da Home.

**Como manter o registro:** antes de trabalhar, conferir o estado atual do PR e do domínio, não só a data deste texto. Em cada handoff, registrar o que mudou, o que falta, PR e SHA, teste com resultado/link e a próxima ação. Separar **em revisão**, **mesclado** e **publicado**: só encerrar após comprovar o deploy exato. Ao concluir, mover o marco para o [histórico](HISTORICO-FASES.md) e manter aqui o próximo passo. Não duplicar o backlog em outros arquivos.

**Ambiente e limites.** O frontend publicado seleciona Supabase para login e dados. Os PRs [#669](https://github.com/welitonsp/quantum-finance/pull/669) e [#671](https://github.com/welitonsp/quantum-finance/pull/671) foram integrados. O estado das migrations hospedadas e a homologação pendente constam no [runbook de MFA](security/MFA_OBRIGATORIO_2026-12-07.md). Os testes usam dados fictícios.


**Continuidade da auditoria:** as entregas por componente e as pendências de integridade estão no [registro de continuidade](audit/QUANTUM-AUDIT-CONTINUIDADE.md), com link de PR, testes e SHA do domínio. O [#749](https://github.com/welitonsp/quantum-finance/pull/749) já está publicado: o mês observado pelo Copilot não inclui datas futuras. O [#751](https://github.com/welitonsp/quantum-finance/pull/751) já separa consumo de aportes e resgates. O [#752](https://github.com/welitonsp/quantum-finance/pull/752) já cancela leituras pendentes ao sair. O [#753](https://github.com/welitonsp/quantum-finance/pull/753) já incorporou o teste da prévia de PDF fictício. O [#754](https://github.com/welitonsp/quantum-finance/pull/754) já faz todos os alertas locais do mês corrente ignorarem lançamentos futuros. Home e banco hospedado continuam em trilhas separadas.

## 1. Executável por agente (código, ordem sugerida)

| # | Item | Origem | Escopo | Status |
|---|------|--------|--------|--------|
| 1 | **F-12** — **FECHADO** (PRs #434–#442): 23 warnings a11y → 0, ESLint gate ativo, sidebar 7 destinos, TopTabs ARIA, focus programático. | Ext. F-12 | `src/` UI | ✅ |
| 2 | **F-13 — FECHADO (risk-based)** — pure-logic (#443) + hooks Firebase (#444) + import modules (#445) + RTL money-forms (#448) = 116 testes. RTL de componentes secundários (GoalsPanel, RecurringManager, CreditCardManager) fica como reforço opcional pós-re-auditoria. **Dossiê de re-auditoria pronto** em `docs/audit/AUDITORIA_EXTERNA_2026-07-11.md`. | Ext. F-13 | testes | ✅ |
| 3 | **F-01 follow-up — UI mirror do consent IA — FECHADO** — `useAiConsent` (realtime) + `AiConsentGate` nas 3 abas de IA e no chat flutuante, CTA para Governança/Privacidade. Follow-up menor: gate na categorização em lote do import (avaliar no L-03). | Ext. F-01 | UI | ✅ |
| 4 | **L-04 — ErrorBoundaries por feature — FECHADO** — `ErrorBoundary` extraído para componente com `label` (fallback nomeado por grupo da sidebar) e `resetKey={currentPage}` (crash numa página não trava mais a navegação; navegar recupera). Boundaries do chat/palette/settings com labels próprios. | Big Four L-04 | UI | ✅ |
| 5 | **L-03 — higiene de tipos — FECHADO** — 21 `any` → **0** (meta era <10); `@ts-ignore` já estava zerado. Tooltip do TimelineWidget tipado; casts de fixture de teste convertidos para `as unknown as T`; todos os `eslint-disable` de `no-explicit-any` removidos. Pendente de decisão de produto (fora deste item): `cardId` inerte no `TransactionForm` — ganhar UI de seleção de cartão ou remover os ramos. | Big Four L-03 | `src/` | ✅ |
| 6 | **M-01 reforço opcional de cobertura** — há suítes para previsão, regras de categoria e ações de importação. O ciclo do leitor e o caminho de prévia do PDF fictício têm cenários de teste próprios: datas, centavos, estorno e ausência de gravação ao cancelar. A revisão de `insightsEngine` distinguiu o motor puro do hook de alertas locais: todos os sinais do mês em curso usam apenas lançamentos até hoje. Os alertas locais também usam a classificação do orçamento para separar aportes e resgates de consumo e renda. A amostra PDF não comprova outros formatos, arquivos protegidos ou digitalizados. | Big Four M-01 | testes | ✅ |

## 2. Owner / infra (fora do alcance de CI)

**C08 · Grupos: bloqueado para correção no banco.** O ensaio isolado reproduziu perda de histórico e cotas na exclusão da conta no esquema versionado. Não use uma conta real para reproduzir. A correção e a homologação do fluxo de preservação exigem mudança no banco e critérios de retenção; nenhuma migration foi preparada ou executada. [Evidência e critérios de saída](audit/QUANTUM-AUDIT-CONTINUIDADE.md#c08--obrigações-compartilhadas-na-exclusão-da-conta). C11/C10: o chat e a auditoria limitam os dados na origem (#757); o chat descarta respostas pendentes de um recorte encerrado e não restaura o histórico após a purga de sessão. A troca de período da auditoria passou em teste isolado. No modo privacidade, o chat é fechado sem reabrir sozinho e os dois acessos ficam ocultos. Em C07, CI confirma a reutilização da mesma chave após perda de resposta; rejeitar dados divergentes continua bloqueado por mudança no banco ([evidência](audit/QUANTUM-AUDIT-CONTINUIDADE.md#transferências-e-idempotência)). Em C11, “Quanto recebi este mês?” segue como consulta quando o histórico está completo; não abre proposta de registro. Em C05, Cartões não exibe limite livre quando há saldo a conferir em faturas fechadas; quitação, atraso e limite efetivo ainda dependem do emissor. Em C12, páginas atrasadas são descartadas após reinício da janela ou quando o histórico atualizado já está completo. [#762 publicado](https://github.com/welitonsp/quantum-finance/pull/762). A atualização em tempo real também preserva as páginas antigas que terminaram de carregar enquanto a busca estava em andamento.

| # | Item | Origem | O que falta | Status |
|---|------|--------|-------------|--------|
| 7 | **M-03 — verificações reais em dispositivo** — MFA TOTP ponta a ponta, FCM push em background, NFC-e real por QR/colagem. O domínio usa Supabase; enrollment/challenge local e gates automatizados estão cobertos. Falta aplicar a migration fail-closed em janela controlada e produzir a prova hospedada conforme o [runbook](security/MFA_OBRIGATORIO_2026-12-07.md), além das provas FCM/NFC-e. | Big Four M-03 | owner + dispositivo | 🔄 |
| 8 | **F-09 restante — proteção de custo/DoS global** — `maxInstances: 20` já aplicado (#409); faltam billing alerts, quotas de projeto e paginação de scans (console GCP/Firebase). | Ext. F-09 | owner/infra | ⬜ |
| 9 | **F-15 — observabilidade** — métricas estruturadas, SLOs e alertas de falha/custo para scheduled functions e callables (hoje jobs só logam contadores). | Ext. F-15 | infra | ⬜ |
| 10 | **L-05 — APM/tracing distribuído** — gap vs. Big Tech, explicitamente aceitável no estágio atual. Evolução: Web-Vitals RUM + budgets por rota (follow-up do F-14). | Big Four L-05 | infra | ⬜ |

## 3. Produto — sequência da Tese Extraordinária

Fase 1 (Radar de Compras) entregue (#363). Restam, em ordem:

| # | Fase | Ideia central | Status |
|---|------|---------------|--------|
| 11 | **Ação de 1 Toque** | Recorrências e sugestão de orçamento no Briefing já têm prévia e confirmação. Se o lançamento existe mas falta confirmar o vínculo, a tela avisa e não oferece registrar o mesmo mês de novo enquanto o cartão estiver montado. Com a prévia aberta, repetir a mesma confirmação em até 15 minutos usa a chave original. A recuperação após fechar a prévia, recarregar a página ou trocar de dispositivo continua pendente de conciliação no servidor. | 🔄 fluxo existente em homologação |
| 12 | **Gêmeo Financeiro** | O simulador já existe. O [#767 publicado](https://github.com/welitonsp/quantum-finance/pull/767) pausa o cálculo com histórico incompleto. O [#768 publicado](https://github.com/welitonsp/quantum-finance/pull/768) exige saldo atual confirmado no Supabase e distingue indisponibilidade de R$ 0. O [#769 publicado](https://github.com/welitonsp/quantum-finance/pull/769) pausa com fontes de compromissos carregando ou com falha conhecida. O [#770 publicado](https://github.com/welitonsp/quantum-finance/pull/770) pausa quando a cobertura de recorrências não é confirmada. O [#771 publicado](https://github.com/welitonsp/quantum-finance/pull/771) aplica a mesma conferência às dívidas. O [#772 publicado](https://github.com/welitonsp/quantum-finance/pull/772) também pausa o Centro de Simulação com histórico incompleto. O [#773 publicado](https://github.com/welitonsp/quantum-finance/pull/773) também exige saldo de partida confirmado no Centro. O [#774 publicado](https://github.com/welitonsp/quantum-finance/pull/774) alinha a receita e a despesa do Centro ao classificador do orçamento. O [#775 publicado](https://github.com/welitonsp/quantum-finance/pull/775) aplica a mesma classificação ao histórico do Gêmeo. O [#777 publicado](https://github.com/welitonsp/quantum-finance/pull/777) usa também no Centro o histórico geral carregado. O [#778 publicado](https://github.com/welitonsp/quantum-finance/pull/778) ancora as datas do gráfico do Centro em hoje. O [#779 publicado](https://github.com/welitonsp/quantum-finance/pull/779) ancora as datas do gráfico do Gêmeo em hoje. O [#780 publicado](https://github.com/welitonsp/quantum-finance/pull/780) usa só meses encerrados nas médias do Centro. [PR #781](https://github.com/welitonsp/quantum-finance/pull/781) mesclado, com deployment de produção READY no SHA `32edfb3` e alias oficial; CI pré e [pós-merge aprovados](https://github.com/welitonsp/quantum-finance/actions/runs/48381482734). [#782 publicado](https://github.com/welitonsp/quantum-finance/pull/782) no SHA `a9e9649`, com base histórica compartilhada, leitura canônica de legados, bloqueio explícito de valor inválido e conservação dos centavos na divisão 65/35. [CI pós-merge aprovado](https://github.com/welitonsp/quantum-finance/actions/runs/48395568219), incluindo 66 E2E, Security e Lighthouse report-only; Vercel READY no domínio oficial. Em revisão na branch `fix/gemelo-income-source-transparency`: o Gêmeo passa a explicitar a receita usada antes dos ajustes, a média histórica separada e a política de não somar fontes sem vínculo. A composição automática de receitas complementares permanece bloqueada por ausência de vínculo inequívoco lançamento–recorrência nos contratos atuais; não inferir pela descrição, valor ou flag `isRecurring`. Seis regressões React adicionadas, aguardando CI. Vencimentos de dívidas/parcelas e controles macro continuam pendentes antes de unificar cenários. | 🔄 fontes em homologação |
| 13 | **Selo de Integridade** | Painel de verificabilidade para o usuário (rastreabilidade centavo a centavo, IA revalidada, LGPD hard-delete). | ⬜ |
| 14 | **Copiloto que Cumpre** | Compromissos verificáveis auditados no Diário de Decisões (`/decisions`). | ⬜ |

## 4. Bloqueados por decisão (NÃO iniciar sem nova decisão explícita do owner)

- 🚧 **`fetchNfce` (fetch automático SEFAZ)** — ADIADO por decisão de produto/segurança (2026-07-04). Gate SSRF pronto e testado (#355). A auditoria externa **recomendou manter** o fluxo manual/consentido.
- 🚧 **Open Finance / BACEN** — bloqueado por mTLS/orçamento.
- 🚧 **Migração automática float→`value_cents`** — segue bloqueada; diagnóstico de 2026-07-04 encontrou **zero documentos legados** em produção (pendência esvaziada na prática).

---

## Ordem de execução recomendada

1. Corrigir pendências de integridade reproduzidas com dados fictícios; manter bloqueios que exigem emissor, banco hospedado ou decisão do responsável.
2. Fechar o que for possível no Gêmeo Financeiro e avançar pelos itens 12–14 sem duplicar entregas. A recuperação da Ação de 1 Toque após recarregar (item 11) segue bloqueada por confirmação no servidor.
3. Retomar MFA, provas em dispositivo e infraestrutura (itens 7–10) somente sob seus critérios e permissões. O redesign da Home continua separado; depende da comprovação das fontes e do teste de compreensão.
