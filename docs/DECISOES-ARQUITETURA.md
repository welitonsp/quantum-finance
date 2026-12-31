# Quantum Finance — Decisões de Arquitetura

> Registra o **porquê** de escolhas técnicas relevantes. Regras ativas derivadas dessas decisões estão em `CLAUDE.md`. Cronologia de implementação em `docs/HISTORICO-FASES.md`.

---
## Inteligência financeira compartilhada — 31/12/2026

A pergunta do usuário define quais fontes consultar. Hoje, Copiloto e conversa compartilham o critério de prioridade de `src/features/intelligence/decisions.ts`. A conversa usa regras locais para as intenções reconhecidas e mantém o fluxo existente para as demais. Cada módulo continua responsável pelos seus cálculos.

| Decisão | Fonte que prevalece | Como evitar um resultado enganoso |
| --- | --- | --- |
| Gastar hoje | Disponível do painel Hoje | Conferir saldo menos compromissos e fatura. Subtrair uma nova compra só uma vez. |
| Chegar ao salário | Saldo de referência, Contas a pagar, data de Remuneração | Usar apenas vencimentos anteriores ao pagamento. Suspender se faltam baixas. |
| Comparar parcelas | Simulador, fechamento do cartão, limites e vencimentos | Separar limite de renda. Só comparar o pico com cobertura de todos os meses. |
| Reservar para metas ou simulação familiar | Planejamento e saldo disponível | Explicitar a hipótese de valor adicional. Nunca lançar uma simulação. |
| Organizar o mercado | Orçamento, consumo líquido e listas abertas | Separar estimativa de gasto realizado. Manter notas fiscais fora da soma do extrato. |
| Revisar o mês | Recorrências, movimentos e histórico sazonal | Manter alertas críticos no Hoje e um máximo de três itens. |
| Projetar caixa | Timeline e Gêmeo Financeiro | Informar escopo e possíveis lacunas de dívidas. Nunca somar cenários sobrepostos. |
| Avaliar patrimônio | Contas, bens, dívidas e faturas | Distinguir patrimônio de dinheiro disponível. Separar aportes do rendimento. |
| Analisar renda | Folha, simulação de IR e etiquetas do extrato | Manter previsão tributária fora do caixa e distinguir MEI de benefícios pessoais. |

### Projeção do orçamento por categoria

O gasto real de Hoje, Orçamentos e chat usa a mesma função em `src/lib/budgetProjection.ts`. O módulo de Orçamentos e a consulta local comparam o ritmo diário com outra estimativa, que soma ao gasto registrado a mediana do que foi gasto após o mesmo dia nos três meses anteriores. Uma devolução futura nunca é presumida.

Para escolher a estimativa, reconstituímos os três últimos meses encerrados. Cada teste usa o gasto até o dia de corte e os três meses anteriores àquele mês. A alternativa precisa ter erro absoluto menor em pelo menos dois testes e na soma dos três. Com histórico incompleto, seis meses sem cobertura contínua de consumo, datas incompatíveis ou lançamentos futuros na categoria, mantém-se o ritmo diário. Os testes usam os lançamentos disponíveis hoje, inclusive correções posteriores. O resultado retrospectivo não garante o próximo fechamento.

A projeção pode alterar a prioridade de revisão do orçamento. Limites, saldos, gastos realizados e alertas de consumo real continuam independentes da estimativa. A seleção é recalculada localmente, sem gravar perfil ou consultar o provedor de IA.

### Distribuição semanal do caixa

A Timeline usa o mesmo histórico completo do chat, com despesas fixas e cartões carregados pela aplicação. O gráfico reutiliza o cenário base da lista. O último dia do horizonte inclui os vencimentos desse dia.

Quando há caixa confirmado e doze semanas consecutivas de gastos variáveis em conta, o cálculo compara a distribuição por dia da semana com a média uniforme. Em cada uma das quatro últimas semanas encerradas, os dois métodos recebem o mesmo total estimado pelas oito semanas anteriores. O erro de cada semana é a soma dos desvios absolutos entre o gasto acumulado previsto e o observado ao final de cada dia. Só adotamos a distribuição semanal quando ela reduz o erro total e vence pelo menos três das quatro comparações.

A distribuição altera apenas as datas dos gastos variáveis de caixa nas semanas completas. A fração final da janela mantém a média diária. Renda, parcelas, recorrências e compras com vencimento de fatura ficam fora desse aprendizado. O histórico é reconstruído a partir dos registros atuais e pode incluir correções posteriores.

### Limites e evolução

- O contexto financeiro integrado é local. Consultas ao Supabase usam a sessão do titular sob demanda. Uma página truncada, uma falha ou uma fonte indisponível não pode ser interpretada como zero.
- A simulação familiar fornece apenas o rótulo e o impacto mensal enquanto o resultado está visível e o chat aberto. Uma comparação de compra pode reter preço em centavos e referência do cartão para a próxima pergunta. Recalcular com as fontes atuais. Descartar ao mudar de escopo, fechar, limpar a memória ou trocar de assunto.
- A interpretação local usa padrões em português. Novas perguntas devem ter testes de ambiguidade, de dados ausentes e de consistência com a origem. Para uma decisão que exija dados de vários módulos, testar pelo menos um caso de sobreposição de valores.
- Uma sugestão precisa melhorar uma decisão concreta no fluxo existente. Quando os dados não sustentarem uma conclusão, explicar o que falta. Preservar a confirmação humana de qualquer alteração segundo o [fluxo de ações](AI_AGENT_CONFIRMED_MUTATION_FLOW.md).
- As consultas locais dispensam geração de texto pelo provedor. Para respostas mediadas por modelo, seguir o [contrato de resposta](AI_RESPONSE_CONTRACT.md). O modelo não é fonte de valores financeiros.


## CI — Firebase Hosting Preview: por que CLI em vez de `action-hosting-deploy`

**Contexto:** O workflow de preview de PRs usava `FirebaseExtended/action-hosting-deploy@v0`. Começou a falhar sistematicamente a partir de meados de 2026-06 (PR #298 fez a correção).

**Problema em 3 camadas (descobertas pelos logs reais):**
1. A action `FirebaseExtended/action-hosting-deploy@v0` falhava no oauth2 (`Failed to authenticate ... premature close`).
2. Canal fixo `pr-<n>` colidia em re-runs (HTTP 409).
3. **Causa-raiz final:** a rede do runner cortava a resposta da API de Hosting (*premature close*) **depois** de o deploy já ter sido aplicado no servidor — a CLI reportava 409 (no create) ou 400 (`is the current active version`, no release) mesmo com o canal **publicado**.

**Correção adotada (`.github/workflows/firebase-hosting-pull-request.yml`):**
- Migrado da action para **CLI `firebase` + `GOOGLE_APPLICATION_CREDENTIALS`** (mesmo padrão já confiável do workflow de merge `deploy_rules`/`deploy_functions`).
- Canal de preview **único por execução** `pr-<n>-<run_id>-<run_attempt>` (TTL 3d, efêmero, **nunca** `live`).
- Após erro no deploy, o passo consulta `firebase hosting:channel:list` e **trata canal já publicado como sucesso** (retry até 3x caso realmente não tenha publicado).
- Secret: reusa o existente **`FIREBASE_SERVICE_ACCOUNT_QUANTUM_FINANCE_39235`** — **nenhum secret novo**.
- `firebase-tools` fica em **`latest`** (o pin `@14.25.0` foi testado e **reintroduziu a falha de auth** no CI → revertido).

**O que NÃO tocar para "consertar" preview:** `.env`, `.env.local`, `firebase.json`, `.agents`, `skills-lock.json`. O deploy de **hosting `live` no merge** segue via action `action-hosting-deploy@v0` (não reportado quebrado) — não foi alterado.

---

## Decisão Operacional — Spark Manual Create (2026-05-09)

> **Nota 2026-07-02:** O projeto foi migrado para o plano Blaze. Esta decisão é histórica; o caminho server-trusted via `createTransaction` (callable) é agora o caminho canônico.

**Contexto:** O projeto `quantum-finance-39235` estava no plano Firebase Spark/free; deploy de Cloud Functions exige Blaze por depender de `cloudbuild.googleapis.com` e `artifactregistry.googleapis.com`.

**Decisão temporária Spark:** Criação manual de movimentações **não pode depender obrigatoriamente** da callable `createTransaction`. Caminho ativo Spark: `useTransactions.add` → `FirestoreService.createManualTransactionWithHistory` → `writeBatch` criando `users/{uid}/transactions/{txId}` e `users/{uid}/transactions/{txId}/history/create` no mesmo commit.

**Regras Spark:**
- `firestore.rules` permite `source=manual` somente quando o `history/create` consistente existe no estado pós-batch; history `CREATE/manual` isolado continua bloqueado.
- Campos proibidos em criação manual client-side: `id`, `uid`, `value`, `importHash` e metadados de conciliação/importação.
- A callable `createTransaction` permanece no código como caminho server-trusted; `enforceAppCheck: true` não deve ser removido por engano.
- Rebaixamento aceito: sem Admin SDK não há autoridade server-trusted plena; a mitigação Spark depende de Rules rigorosas e testes de emulator.

---

## Decisão Técnica — FASE 7E-1: Idempotência em Criação Manual Spark (2026-05-11)

> **Nota 2026-07-02:** Esta decisão cobre a criação manual client-side. A transferência passou a ter idempotência server-side via `createTransfer` (PR #313, TTL 24h).

**Problema:** Retry de criação manual poderia criar duplicatas se o commit fosse ambíguo.

**Solução adotada:**
- O `txId` final da criação manual Spark é reservado uma vez em `useTransactions.add`/`addBatch` antes de enfileirar a operação.
- A `AddOp` pendente preserva esse `txId` entre retries; `processQueue` repassa sempre o mesmo ID para `FirestoreService.createManualTransactionWithHistory(uid, data, txId)`.
- `FirestoreService.createManualTransactionWithHistory` aceita `txId` explícito fora do payload financeiro, usa esse ID no documento `transactions/{txId}` e mantém `history/create` como ID fixo.
- O payload financeiro continua sem `id`, `uid`, `value` legado e `importHash`; `value_cents` segue como valor canônico.
- Em erro ambíguo de commit, o helper lê `transactions/{txId}` e `history/create`; se ambos já existem e batem com o payload canônico, retorna sucesso com o mesmo `txId`. Documento divergente ou history ausente propagam o erro original.
- `firestore.rules` não foi alterado nesta fase; a idempotência foi implementada apenas por ID estável no cliente e verificação segura pós-erro.

---

## Auditoria de Recorrentes — FASE 6C: Por que P3 Controlado?

**Contexto:** Auditoria de recorrentes (`ADD_RECURRING` / `UPDATE_RECURRING` / `DELETE_RECURRING`) permanece **client-side fail-silent** como **P3 controlado**.

**Risco identificado:**
- Fluxo em `src/hooks/useRecurring.ts` grava operação principal e dispara `AuditService.logAction` em `void` (fire-and-forget). Não-atômico.
- Usuário autenticado pode gravar audit_log semanticamente válido sem operação principal correlata, porque `firestore.rules:isValidAuditLog` valida sintaxe mas não coerência action↔entity.

**Por que aceitar P3 (não P0/P1):**
- Risco contido em **self-forgery dentro do próprio uid** — não afeta outros usuários.
- **Sem impacto em** `value_cents`, `importHash` ou `LedgerService`. `recurringTasks` é metadado de intenção; ocorrências reais materializadas viram `Transaction` via callable server-trusted.

**Decisão:** Migração para Cloud Functions adiada até que recorrentes ganhem semântica de auto-execução de movimento. Reavaliar como **FASE 6D** se essa semântica surgir ou se auditoria externa exigir trilha não-forjável.

**Mitigação atual:** Cobertura de Firestore Rules reforçada com **bloco B19 (5 testes negativos)** em `src/__tests__/firestoreRules.audit.test.ts`: entity inválida, cross-uid, schemaVersion incorreta, chave extra fora da whitelist, `details` acima de 500 chars.

---

## Transferências Server-Trusted — Por que Callable em vez de writeBatch? (PR #313)

**Contexto:** Antes do PR #313, `transferRepo.ts` usava `writeBatch` client-side para criar a transação de transferência. As Firestore Rules negavam `type: 'transferencia'` na criação client-side, então **transferências estavam quebradas em produção** (F-01 da auditoria 2026-07-01).

**Por que não consertar as Rules para permitir transferência client-side:**
- Transferência envolve movimentação de saldo de **duas contas** atomicamente (débito origem + crédito destino). Um writeBatch client-side não tem acesso ao Admin SDK nem pode garantir consistência cross-document com isolamento de server.
- Rules de `accounts/{accountId}` exigiriam lógica complexa de validação server-side de saldos, quebrando o princípio de Rules simples.
- Sem autoridade server-trusted, o client poderia manipular `amount` ou os IDs de conta.

**Decisão adotada (PR #313):**
- Nova callable **`createTransfer`** (7ª Cloud Function): recebe `{fromAccountId, toAccountId, amount, description, date}`, valida, debita `fromAccount.balance`, credita `toAccount.balance`, grava `transactions/{txId}` com `type: 'transferencia'`, grava histories da transação e das duas contas — tudo em uma única operação atômica Admin SDK.
- Idempotência via `idempotency/{idempotencyKey}` com TTL 24h (mesmo padrão de `executeAgentAction` e `createTransaction`).
- Rules negam create/update client-side de `type: 'transferencia'` e de `usage/ai_calls`.
- `transferRepo.ts` passa a chamar a callable com `idempotencyKey` gerado no client.

**Branch `feature/agent-register-transfer`:** implementada sob a premissa antiga ("sem mover saldo, Functions = 6"). Após #313, deve ser rebaseada para delegar à callable `createTransfer`.

---

## Logs Server-Trusted — `system_logs` e `audit_logs` de Transação (P2 hardening 2026-07-02)

**Contexto:** A auditoria tripla de 2026-07-02 (checklist `CHECKLIST_HARDENING_2026-07-02.md`, 100% concluído e removido em 2026-07-14 — histórico git) apontou que `users/{uid}/system_logs` (chamadas de IA) e `users/{uid}/audit_logs` de `BULK_UPDATE`/`UNDO_BULK_UPDATE` eram gravados **client-side** (`addDoc` direto), permitindo self-forgery — o próprio usuário podia forjar entradas sem a operação correlata ter ocorrido.

**Decisão adotada:**
- **`system_logs`:** já existia um caminho server-side (`writeStructuredLog` em `functions/src/index.ts`, usado por `chatWithQuantumAI`, `generateAuditReport` e `categorizeTransactionsBatch`). A escrita client-side redundante em `AICategorizationService.ts` (`writeSystemLog`, tipo `AI_CALL`) foi removida — cada chamada de `categorizeWithAI` já dispara `categorizeTransactionsBatch`, que loga `BATCH` server-side. Rules: `create` client-side em `system_logs` agora é **sempre negado**.
- **`audit_logs` de transação:** nova callable **`logAuditEvent`** (Admin SDK) recebe `BULK_UPDATE`/`UNDO_BULK_UPDATE` e grava com `serverTimestamp()`. `AuditService.logTransactionAudit` substitui `AuditService.logAction` nesses 2 casos em `useTransactions.ts`. Validação pura em `functions/src/auditLogValidation.ts` (padrão de `transferValidation.ts`). Rules: `isValidAuditAction` não aceita mais `BULK_UPDATE`/`UNDO_BULK_UPDATE` no create client-side.

**O que NÃO migrou (fora de escopo, mantido client-side):**
- **`ADD_RECURRING`/`UPDATE_RECURRING`/`DELETE_RECURRING`:** decisão "P3 controlado" permanece vigente (ver seção "Auditoria de Recorrentes — FASE 6C" acima) — risco de self-forgery já aceito e mitigado por Rules; sem semântica de auto-execução que justifique o custo de migrar.
- **`IMPORT_TRANSACTION`:** grava dentro da **mesma `runTransaction` atômica** do Modelo A em `LedgerService.ts` (cria a transação + history + audit_log num único commit client-side). Mover para Admin SDK exigiria reescrever todo o pipeline de import como callable — fora do escopo desta migração pontual e dentro da zona proibida de "escritas e histórico atômicos" sem fase própria autorizada.

**Cobertura:** `src/__tests__/firestoreRules.audit.test.ts` blocos B10/B10b (deny) e T (system_logs deny + read allow); `functions/test/auditLogValidation.test.js` (validador puro).

---

## Migração de Floats Legados — Desbloqueio Parcial e Controlado (FASE 10D, rodada 2)

**Contexto:** a migração automática de `value` (float) → `value_cents` seguia bloqueada por decisão (`CLAUDE.md` — "Migração de Legado"). Toda a ferramenta existente (`functions/scripts/{diagnoseLegacyTransactions,legacyMigrationPolicy,executeLegacyMigration,rollbackLegacyMigration,backupLegacyCandidates}.js`) era, de propósito, só dry-run/plan — nenhum caminho real de escrita existia. O motivo original: não há regra de arredondamento segura para escalas ambíguas (ex.: um `value` inteiro como `1234` pode ser R$ 1234,00 ou R$ 12,34) sem `Math.round`/`parseFloat`, terminantemente proibidos no projeto.

**Decisão adotada nesta rodada:** desbloquear **apenas** o subconjunto inequívoco — documentos classificados `migrationEligible` por `legacyMigrationPolicy.classifyLegacyTransaction` (já têm `value_cents` seguro, `Number.isSafeInteger`; falta só o bump de `schemaVersion`/`source`, zero matemática monetária nova). Casos `adminRepairRequired`/`unknownShape`/escala ambígua **continuam bloqueados** — exigem decisão humana caso a caso, nunca conversão automática.

**Implementação — `functions/scripts/executeLegacyMigrationSafe.js` (novo arquivo, separado de propósito):**
- `executeLegacyMigration.js` **não foi tocado** — permanece um dry-run planner puro, com seu guardrail estático original intacto (`functions/test/executeLegacyMigration.test.js` continua garantindo ausência total de tokens de escrita nesse arquivo). A nova capacidade de escrita vive **só** no novo arquivo, isolada e fácil de re-bloquear (bastaria remover esse arquivo).
- `--execute` é obrigatório explicitamente; sem ele, lança erro fixo (não há modo dry-run aqui — para relatório sem escrita, usa-se `executeLegacyMigration.js`).
- Exige `--backup-file` apontando para um backup válido de `backupLegacyCandidates.js`, revalidado com a mesma lógica de checksum/schema de `rollbackLegacyMigration.js` (`validateBackupPackage`, reaproveitado, não duplicado).
- **Fail-closed em lote:** classifica todos os documentos do lote antes de escrever qualquer um; se **qualquer** documento não for `migrationEligible`, ou não estiver coberto pelo backup validado, a execução inteira aborta sem escrever nada. Não existe "escrever os elegíveis e pular o resto".
- O patch escrito é sempre `{ schemaVersion: 2, source? }` — o mesmo que `buildMigrationPlan` (já existente, não duplicado) calcula. Nunca `value_cents`/`value`.

**Passo 0 — concluído em 2026-07-04:** `diagnoseLegacyTransactions.js` (read-only) rodado contra o Firestore de produção real (`quantum-finance-39235`). Resultado: **4 transações totais analisadas, todas já com `value_cents` válido; zero (`hasLegacyValue: 0`) documentos com o campo float legado `value`.** `conversionCandidateTotal: 0` — nenhum documento `migrationEligible` no momento. `executeLegacyMigrationSafe.js` permanece destravado (capacidade pronta) mas **sem alvo real para executar** nesta base. Reavaliar se o volume de transações crescer significativamente ou se uma importação futura reintroduzir documentos no formato legado.

**Cobertura:** `functions/test/executeLegacyMigrationSafe.test.js` — flag obrigatória, fail-closed em lote misto, checksum de backup inválido rejeita antes de qualquer leitura, relatório sanitizado, guardrail estático de matemática financeira proibida (reafirmado, não relaxado).

---

## NFC-e — Fase fechada no modelo "zero rede"; fetch automático ADIADO (2026-07-04)

**Contexto:** a FASE Compras Inteligentes/NFC-e entregou o modelo seguro completo em 4 PRs: parser XML local (#352), parser de HTML colado da consulta pública (#354), gate SSRF com suíte do threat model §12–§16 (#355, `functions/src/nfceUrlGate.ts`, 48 testes + guardrail estático anti-rede) e UI de importação com revisão humana obrigatória gravando via callable `recordPriceObservation` rate-limited (#356). Nenhum byte sai do dispositivo durante o parse.

**Decisão (owner, 2026-07-04): a callable `fetchNfce` — fetch automático da NFC-e na SEFAZ — fica ADIADA, mesmo com o gate SSRF pronto e aprovado.**

**Por quê:**
1. O fluxo por QR Code/colagem já entrega o valor de produto (histórico de preços por item fiscal real) sem abrir NENHUMA superfície de rede no backend.
2. O CAPTCHA das consultas públicas da SEFAZ frequentemente inviabiliza o fetch automático na prática — o ganho marginal não paga o risco operacional.
3. Princípio do projeto: superfície de ataque só se abre quando o valor que ela destrava é comprovado por uso real.

**Invariantes enquanto a decisão vigorar:**
- NÃO implementar `fetchNfce` nem qualquer request/scraping para SEFAZ.
- NÃO adicionar código de rede aos módulos de parse (`nfceParser.ts`, `nfceHtmlParser.ts`) nem ao gate (`nfceUrlGate.ts` — guardrail estático no teste falha o CI se acontecer).
- NÃO alterar o threat model.
- Manter revisão humana antes de gravar qualquer observação de preço.

**Reversão:** exige nova decisão explícita do owner. Quando/se ocorrer, a implementação DEVE consumir o gate existente (resolver DNS → `assertResolvedAddressesAllowed` → conectar no MESMO endereço validado; redirects proibidos; limites de payload/timeout já normativos no módulo).

---

## Remuneração (P15) — módulo próprio, folha como referência (2026-12-23)

**Contexto:** o dono recebe contracheque mensal e ficha anual em PDF do RHNet e precisa deles no controle do mês e no Imposto de Renda. O salário também aparece no extrato do banco.

**Decisões:**
- **Módulo próprio, com atalho em Planejamento (D1).** Especificação em `docs/product/P15-GESTAO-REMUNERACAO.md`.
- **Esquema do #960:** `payroll_sources`, `payroll_monthly_records` (uma versão por retificação) e `payroll_rubric_entries`. O cliente só lê; a escrita passa por `save_my_monthly_payroll`, que confere titular, totais e versão esperada.
- **Dois portões independentes:** `payroll_write_control.enabled` no banco e `VITE_ENABLE_PAYROLL_SAVE` no app. Desligar qualquer um interrompe a gravação sem apagar registros.
- **O caixa é o extrato (D2, D4).** Salvar a folha não cria lançamento. O líquido só entra em Movimentações com confirmação, e um crédito igual já existente é aproveitado.
- **Consignados (D3):** propostos em Dívidas na primeira folha e atualizados depois. Desconto que some gera aviso, nunca baixa.
- **Vários PDFs (D5):** lidos em fila, cada um com a própria conferência e confirmação.
- **Testes só com valores fictícios (D6).**
- **Outras telas usam a folha só como referência (R12).** Hoje, Planejamento, Gêmeo e Calendário mostram a última folha ao lado dos números, sem somar a saldo, projeção ou "Posso gastar". Motivo: o mesmo salário já entra pelo extrato ou pela receita fixa. Sem folha, a tela diz que não há base e nunca mostra zero.
- **IA (R13):** a especificação previa enviar totais da folha à IA com consentimento. Foi escolhida a alternativa mais restrita: a resposta é montada no aparelho, com valores exatos, e nada é enviado.
