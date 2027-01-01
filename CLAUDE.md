# Quantum Finance — Base de Conhecimento do Projeto

> Este arquivo é o ponto de entrada de contexto para qualquer agente de IA (Claude, Codex, etc.) que trabalhe no projeto. Mantenha-o atualizado a cada marco relevante. Não use este arquivo para guardar credenciais ou dados sensíveis.
> **Histórico de fases/PRs:** [docs/HISTORICO-FASES.md](docs/HISTORICO-FASES.md) · **Decisões arquiteturais:** [docs/DECISOES-ARQUITETURA.md](docs/DECISOES-ARQUITETURA.md)

## Escopo do produto (leia antes de qualquer tarefa)

**Finalidade:** gestão financeira pessoal — movimentações, contas, cartões, remuneração (contracheque e ficha anual), **imposto de renda**, patrimônio, investimentos, planejamento e inteligência financeira. Todo recurso de IR e de contracheque mora aqui.

**Outro produto do mesmo dono:** a Calculadora AC4 (`calculadora-ac4-pmgo/calculadora-ac4-pmgo.github.io`) trata só do Serviço Extraordinário AC4 da PMGO. Em 12/2026 um módulo de IR foi feito lá por engano: [relatório](docs/audit/INCIDENTE-IR-CALCULADORA-AC4.md).

**Antes de qualquer alteração**, confirme o repositório (`git remote -v` deve mostrar `welitonsp/quantum-finance`). Se o pedido chegar no meio de um trabalho em outro projeto, pergunte ao dono qual é o destino antes de implementar.

## Comece pelo checklist vivo

Antes de abrir ou retomar um PR, leia [as pendências](docs/PENDENCIAS.md), a única lista do que falta. Ela tem prioridade sobre os resumos históricos abaixo; o registro das entregas antigas está em [docs/HISTORICO-PENDENCIAS.md](docs/HISTORICO-PENDENCIAS.md). Não abra lista de pendências em outro arquivo. Para a Home, siga a [especificação P14](docs/product/P14-HOME-HOJE.md).

## Nota de versão em todo PR que muda o app

Cada PR traz um arquivo novo em `src/features/version/notes/`, com o número seguinte ao da `main`, o que mudou e qual IA fez. O dono usa Claude e ChatGPT e acompanha por esse número. O CI reprova sem a nota. Passo a passo em [AGENTS.md](AGENTS.md).

## Quantum Intelligence (P6)

- A aba IA separa análises locais de ferramentas com consentimento. Os cartões usam lançamentos disponíveis no dispositivo, identificam período e fontes, e não enviam informações ao provedor de IA. Com os valores escondidos, os cartões ficam e só o dinheiro vira «••••».
- Consultar análises ou navegar para Planejamento não grava nem gera evento de auditoria. O contrato de consentimento, confirmação humana e auditoria das ferramentas existentes permanece inalterado no servidor.

## Estado Atual — 2026-12-23

- **O que vale hoje:** produção em Supabase + Vercel, dados reais em uso, login com autenticador obrigatório e folha salva pelo app. Os números e PRs das linhas de 07/2026 abaixo são históricos.
- **Testes sobre o Supabase:** `e2e/local-supabase/` (MFA, inscrição, criar/importar/excluir lançamentos e 20 mil linhas) roda no workflow `supabase-mfa-local.yml`. Os E2E de `e2e/tests/` também usam o Supabase local, com uma conta nova por teste ([como rodar](e2e/README.md)).
- **Permissões do banco:** desde 25/12/2026 (`20261225020000`) tabela, sequência e função novas nascem sem acesso para o app. Toda migration nova precisa do `grant` explícito do que a tela usa para `authenticated`, nunca para `anon`; `rls_permissoes_minimas.sql` reprova o que nascer aberto.
- **Monitor:** `production-monitor.yml` confere página, login, banco e função da IA (o GitHub atrasa ou pula agendamentos). `monitor-watch.yml` avisa quando um monitor agendado para. Os dois abrem uma issue em falha e fecham sozinhos.
- **Tempo real:** o banco emite um evento por linha. Quem ouve usa `subscribeSharedChannel` (agrupa rajadas) ou o debounce da janela de lançamentos. Nunca ligar uma consulta direto ao evento.
- **Função `quantum-ai`:** desde 23/12/2026 (v16) a produção é igual ao repositório e só aceita, pelo navegador, o domínio do app, as prévias da Vercel e localhost. Domínio novo entra no secret `ALLOWED_ORIGINS`. O monitor confere a barreira.
- **Folha salva fora de Remuneração:** Hoje, Planejamento, Gêmeo, Calendário e chat só leem a última folha (`usePayrollReference`, `payrollChat.ts`). É referência: nunca entra em saldo, projeção ou "Posso gastar", e as perguntas sobre contracheque não vão ao provedor de IA.
- **Contas a pagar** (`src/features/bills/`): conta = `recurring_tasks` com `auto_post` (falso = espera o "Paguei"; verdadeiro = o agendador lança). A situação sai só de `bills_of`/`my_bills` no banco; tela e lembrete não a recalculam. Fatura vencida sem pagamento ligado é "a conferir", nunca "atrasada". É a tela única de contas: Despesas Fixas saiu do menu em 23/12/2026 e `recurring` leva a `contas-a-pagar`. Parcela de dívida entra em `bills_of` com `kind = 'divida'` e só se paga por `pay_debt_bill`; vencida sem registro é "a conferir", e consignado do contracheque fica fora.
- **Pergunta de cadastro** (`bills/BillSuggestions.tsx`, em Hoje e em Contas a pagar): conta que se repete no extrato e ninguém cadastrou vira pergunta, uma por vez, e só grava com o toque da pessoa, sem lançar sozinha. Quem decide o que falta cadastrar é só `unregisteredBills` (`billSuggestions.ts`), que «Quanto já devo» também usa. Cada dívida fica com um único pagamento do extrato, o de valor mais próximo da parcela. Conta com outro nome é reconhecida por `trackedBills`.
- **Quanto já devo no mês** (`bills/monthlyDebt.ts`; cartão em Hoje e «Mês a mês» em Contas a pagar): só leitura, nada gravado. Até 35 dias à frente, contas e parcelas vêm só de `my_bills`; depois, do cadastro. Faturas saem de `upcomingInvoices`, e o pagamento da fatura nunca entra. Conta achada no extrato entra como prevista, fora as já cadastradas, as faturas e as que têm o valor da parcela de uma dívida. Pagamento ligado à conta de outro mês conta só no mês dela. Do dia 25 em diante o destaque é o mês seguinte. Em Hoje o número grande é o que falta pagar (`openCents`), com contas certas e previsão separadas (`openGroupCents`). Sem todas as fontes confirmadas não há total.
- **Parcela de dívida:** o valor sai só de `debtInstallment` (`src/lib/debtMath.ts`) e de `debt_installment_cents` no banco, sempre com a mesma conta. `debts.amortization` é `price` (parcela fixa) ou `sac` (diminui, comum em imóveis); `monthly_fee_cents` são seguro e taxas, que não abatem. No SAC o depósito arredondado não adianta a dívida. `fixed_payment_cents` é o valor combinado entre pessoas, só sem juros: qualquer Pix abate inteiro e o número de parcelas sai do saldo (`fixedInstallmentsLeft` e o gatilho `debts_fixed_installments`). A correção do saldo entra por «Atualizar saldo».
- **Pagamento ligado ao extrato:** «Paguei», «Paguei a parcela» e «Abater pagamento» usam o mesmo `StatementPicker` (`src/features/statementMatch/`), que só lista saída de conta ainda não ligada a conta ou dívida (`searchStatement`, `usedTransactionIds`). Ao categorizar em Movimentações (formulário e lote), «É pagamento de financiamento ou empréstimo?» abate pela mesma conta, em `debts/debtLinks.ts` (`linkPaymentsToDebt`): do mais antigo para o mais novo, nunca o que é de antes do cadastro da dívida, nem consignado.
- **Consignado do contracheque:** é a dívida com «(rubrica 000000)» no fim do nome (`isPayrollLoanDebt`, mesma regra em `bills_of`). A parcela já vem descontada do salário: conta no saldo devedor, nunca em Contas a pagar, «Quanto já devo», Gêmeo ou outra projeção de caixa. Empréstimo que aparece no contracheque é proposto por `planLoanSync` (novo, parecido com um já cadastrado ou contrato renovado) e só entra com um toque; contracheque com mais de 2 meses não cadastra. Saldo e juros saem de `debts/loanTerms.ts`, também no cadastro à mão.
- **Contrato da Caixa em PDF** (`debts/loanContract.ts`, botão «Ler contrato» em Dívidas): lê a «Planilha de Evolução do Contrato» no aparelho, sem guardar o PDF, e só aceita se as contas do documento fecharem. No consignado a contagem da folha é mantida (a folha de um mês paga a parcela do mês seguinte) e só saldo e juros mudam; a diferença de parcelas entre folha e banco é mostrada, nunca corrigida. Consignado novo entra pelo contracheque, não pelo contrato. O mesmo botão lê o «Demonstrativo de Evolução - Habitação» (`debts/housingStatement.ts`, só SAC); diferença de saldo dentro da correção do mês não vira atualização.
- **Bens** (casa, carro; tabela `assets`, cartão em Patrimônio): valor de hoje informado pela pessoa, sem descontar o financiamento, que já sai em Dívidas. Contam só no patrimônio líquido e no endividamento (`computeAccountsNetWorth`, `useFinancialMetrics`, `PatrimonioPage`); nunca em saldo, reserva, metas, projeção ou "Posso gastar" (`ativosCents` fica sem eles). Sem a lista confirmada, o patrimônio mostra «—».
- **Investimentos** (`src/features/investments/`): rentabilidade só pelo motor `performance.ts`, com o saldo informado por mês em `account_reconciliations`. O saldo de hoje de uma conta de investimento é o último informado + o que entrou e saiu depois (`investmentValues.ts`, aplicado em `useAccountsSupabase`); não somar `cash_position` direto para essas contas. Aporte e resgate lançados na conta usam «Aplicação em»/«Resgate em», que `isInvestmentMovement` tira de receitas e gastos.
- **Lembrete no celular:** Web Push sem Firebase. pg_cron `qf-lembrete-contas` (11:00 UTC) → `push_outbox` → função `lembrete-contas` (publicar com `verify_jwt` desligado; ela confere o `x-call-token` de `push_server`). Desde 24/12/2026 o pg_cron `qf-lembrete-extrato` (11:05 UTC, `queue_stale_statement_reminders`) avisa no máximo uma vez por semana quando uma conta ou cartão passa de 7 dias sem lançamento novo, e abre a tela Hoje. O aviso leva só quantidades. A chave VAPID nasce na primeira execução: não apagar `push_server`, ou os aparelhos precisam ligar de novo.
- **Sobra do orçamento:** `budgets.carry_over` liga a sobra por limite; o valor nunca é gravado, sai de `withCarryOver` (`src/lib/budgetCarryOver.ts`). Telas e avisos leem `limitCents` (limite + sobra); para editar ou repetir o limite, `targetAmountCents`. Sem o histórico inteiro carregado a sobra não entra.
- **Estorno de cartão:** reduz o gasto, nunca é receita. Somar só com `budgetFlowDirection` + `budgetFlowCents` (ou `budgetSpentCents` nos limites) de `transactionUtils.ts`; `dashboard_totals` usa a mesma regra (`card_credit_line`).
- **Pix pago com o cartão:** no extrato da conta vêm «CREDITO LIBERAD PIX» e «PIX CARTAO»; a compra está na fatura. O par da conta não é receita nem gasto: `isCardPixBridge` no app e `card_pix_bridge` em `dashboard_totals`, sempre com a mesma regra.
- **Esconder valores (olho no topo):** a máscara é única, em `src/shared/lib/valueMask.ts`, e vale para a página inteira. Tela nova já nasce coberta: não criar máscara própria. Campo de dinheiro precisa de `inputMode="decimal"` (ou `type="number"` com `step`) para virar bolinhas. Texto livre de IA fica fechado nesse modo.
- **Largura das telas:** nenhuma tela tem largura máxima; o que sobra vira coluna, com `quantum-fill-row` ou `ModuleColumns` ([regra](docs/QUANTUM-LAYOUT-DESKTOP.md)). Tela nova entra em `PAGES` de `e2e/tests/28-largura-das-telas.spec.ts`.
- **Gastos do cartão** (aba Gastos em Cartões): os números saem só de `src/lib/cardSpending.ts`, por fatura (`buildCardStatement`), com estorno abatendo o grupo da mesma loja. A separação de Alimentação em Mercado e Lanches é só de exibição: não gravar como categoria. Média, ritmo e «Vale conferir» também saem de lá; o ritmo de Hoje e o da fatura usam o mesmo `PaceChart`. Trocar a categoria na aba passa por `changeCardCategory` (`App.tsx`), com desfazer; regra nova só se a pessoa marcar.
- **Parcelas do cartão** (`src/lib/cardInstallments.ts`): a fatura importada traz «LOJA 04/10», e daí sai a previsão das parcelas que faltam. Nada é gravado: importar a fatura seguinte troca a prevista pela lançada. `useCreditCards` soma a previsão em `committedFutureCents`, `openTotalCents` e no limite livre (Cartões, Dívidas e simulador); `faturaCents` continua só com o lançado, e as projeções de saldo não usam a previsão. O patrimônio desconta `totalOwedCents` (faturas e parcelas a vencer), igual a Dívidas. Quem precisar do valor de cada próxima fatura usa `upcomingInvoices`. Conferido com o «Total para próximas faturas» de 13 PDFs do Itaú.
- **Quem usou o cartão** (`src/lib/cardPeople.ts`): nome, final e forma de pagamento (`card_holder`, `card_final`, `card_channel`) saem só da fatura do Itaú; a forma vem do símbolo ao lado da data, que é imagem (`itauPurchaseMarks.ts`, pelo tamanho em pixels). Compra sem símbolo é «Fatura não informa»: nunca deduzir pela loja. Aparece no selo de Movimentações, em dois filtros e na aba Gastos. As três colunas não entram na conferência de repetidos.
- **Faturas em lote:** vários arquivos na importação abrem `BatchInvoicePanel`; a decisão do que entra fica só em `import/batchInvoices.ts` (soma igual ao total impresso, também depois de preparar as linhas). A IA de categorias aceita até 100 descrições por pedido.
- **Categoria na importação:** a ordem fica só em `import/categorizeImportRows.ts`: parcela anterior da mesma compra (`installmentCategory.ts`: mesmo cartão, loja, número de parcelas e valor), regra da pessoa, dicionário, categoria do banco e IA. Toda fonte precisa servir ao tipo da linha: estorno nunca fica preso numa palavra de gasto.
- **Conciliar na importação:** quem escolhe o par é só `rankMergeCandidates` (nunca entrada com saída; um lançamento responde por uma linha só), e `processResolvedImportBatch` grava apenas o que mudou. Teste de conciliação usa o lançamento como sai de `mapTransactionRow`: com um simplificado, o defeito de 12/2026 passou despercebido.
- **Seleção em Movimentações:** só vale o que está no conjunto da tela; mudou período, filtro ou conta (`scopeKey`), ela cai. Exclusão só se anuncia quando o banco confirma (`onSaved`).
- **Lotes em Movimentações:** exclusão grande vai em blocos de 200 e categoria em até 500 por vez. Se um bloco falha, `PartialBatchError` (`shared/lib/partialBatch.ts`) leva os ids já confirmados: só o resto é repetido, volta à lista ou segue marcado. O banco não dá erro quando o lançamento já foi excluído em outro aparelho, só não muda: `bulkUpdateTransactions` e `undoLastBulkUpdate` devolvem os ids que ficaram de fora, e a tela conta só o resto. O desfazer pula o que mudou de categoria depois do lote. Desfazer a categoria nunca mexe na dívida sozinho: o aviso oferece «Desfazer na dívida».
- **Filtros salvos** (`savedFiltersStore.ts`): por conta e só no aparelho. Filtro com texto, valor ou nome de pessoa nunca é gravado, vale até fechar o app.
- **Faixa do topo de Movimentações** (`HistoryPage`): período, Diversos (recolhida) e importação ficam numa linha só, e o primeiro lançamento precisa aparecer sem rolar nos três tamanhos (`42-movimentacoes-enxuta.spec.ts`). No celular, tipo, histórico, exportar e relatório ficam em Filtros. Bloco novo não entra acima da lista.
- **SMS do cartão** (`src/features/cardSms/`): botão «Colar SMS» em Cartões (`PasteSmsSheet`). A leitura e a comparação saem só de `src/lib/cardSms.ts`, e a compra é um lançamento manual com `fit_id` `sms:` (`isSmsPurchase`). Quem troca a compra pela linha da fatura é o gatilho `transactions_invoice_replaces_sms`, com as mesmas regras de par: mudou um lado, mude o outro. Texto não reconhecido nunca vira lançamento. Não existe entrada de SMS sem login: a do iPhone foi removida em 24/12/2026 (`20261225010000`).
- **Categorias e grupos:** catálogo único em `src/shared/data/categoryCatalog.ts` (grupos com cor e ícone + categorias padrão com tipo e grupo). O lançamento grava só o nome da categoria; o grupo sai de `groupOfCategory` (coluna `categories.group_key` para as criadas pela pessoa, senão o catálogo, senão Outros). O grupo Pagamento de cartão fica fora do gasto por categoria e do orçamento. Listas de categoria usam `CategoryOptions` (por grupo). `ALLOWED_CATEGORIES` continua sendo a lista da IA (espelho em `quantum-ai/prompt.ts`); as subcategorias novas não entram nela.
- **Re-categorizar em lote** (`TransactionsManager`): a lista traz toda categoria que serve a pelo menos um dos selecionados (`categoriesForAnyDirection`). A escolhida só é gravada nos lançamentos do tipo dela; os do outro tipo não mudam e seguem selecionados, com aviso antes de aplicar.
- **Totais de Movimentações** (`TransactionSummary`): um lugar só, acima da busca. Sem filtro é «Resumo do período»; com filtro, os mesmos cartões viram «Resultado do filtro». A soma sai só de `calculateTransactionTotalsCents`, e o que ela ignora (transferência, Pix pago com o cartão) é dito em «Fora da soma» (`notSummed`). O pagamento da fatura só fica fora quando há compras do cartão na mesma lista. Não criar outro bloco de totais na tela.
- **Uma conta só para cada número** (auditoria de 31/12/2026): projeção de saldo sai só de `computeCashflowTimeline` (Hoje usa `forecastFromTimeline`); conta já registrada, mesmo paga adiantada, é `occurrenceRegistered`; pagamento antigo de conta cadastrada sai da média por `registeredBillPayments`; gasto acima da média, só `computeAnomalies`; despesa fixa ou essencial, só `src/lib/costNature.ts`. Não refazer essas regras em tela.
- **Regras de categoria:** casar sempre por `categoryFromUserRules` (`src/utils/userCategoryRules.ts`), que aceita o texto do extrato e a forma sem números.
- **Janela nova** (diálogo, gaveta): `role="dialog"` com nome, `useDialogFocus` (prende o Tab e devolve o foco) e Esc para fechar.
- **Combinado e resultado** (Governança > IA): o veredito de limites, metas e ações da IA sai só de `src/lib/commitments.ts`, calculado na hora e nunca gravado. Sem o histórico inteiro ou sem lançamentos no mês, o resultado é «Sem como conferir».
- **Selo de Integridade** (Governança): `src/lib/integritySeal.ts` refaz no app o que `cash_position` e `dashboard_totals` somam no banco. Mudou a regra de um lado, mude o outro: a tela mostra a diferença.
- **Restaurar a cópia de dados** (Privacidade, `RestoreCopySection`): grava só por `restore_copy_rows` no banco, que ignora o que já existe e define o dono pelo login. Tabela nova da pessoa entra em `EXPORTABLE_TABLES`, em `RESTORABLE_TABLES` (`restoreCopySupabase.ts`) e na lista da função; trilhas gravadas pelo servidor ficam fora.
- **Contas de Compras** (`src/features/shopping/`): totais e situação da lista saem só de `deriveList` (`hooks/shoppingListItems.ts`), gravados juntos a cada edição; item marcado sem preço é «não sei», nunca zero. Preço × quantidade é só `lineTotalCents`. Comparação de preço exige a mesma unidade (`productUnitKey`). Preço com `sourceListId` é estimativa de lista, não compra: as telas partem de `paidObservations`. Cada lista conta no orçamento do próprio mês (`summarizeMarketMonth`), na tela e no chat. Itens só mudam por `changeItems` (`useShoppingListsSupabase.ts`): grava se `updated_at` ainda for o lido, senão lê de novo e refaz o pedido; conflito que só a pessoa decide é `ListConflictError`. Lista nova e preços da nota (`record_price_observations`, em lote, 240 por hora) levam id criado no aparelho, para a repetição não duplicar.
- **Notas fiscais guardadas** (`nfce_notas`, cartão em Compras): o documento inteiro, montado só por `buildNota` (`shopping/lib/nfceNote.ts`) e conferido no banco por `nfce_itens_valid`. Imutável, uma por chave, e nunca entra em gasto. Nulo é «a fonte não informa»; a diferença até o total é mostrada, nunca corrigida.
- **Backup:** automação pronta (`backup-daily.yml`), desligada até o dono configurar os segredos. Nunca rodou.

### Registro de 2026-07-15

- **2026-11-21 — virada para Supabase + Vercel:** só existe Supabase (o endereço fica em `.env.production`). Banco/RLS/RPCs em `supabase/migrations/` (testes em `supabase/tests/`), IA na função de borda `supabase/functions/quantum-ai` (secret `GEMINI_API_KEY`), recorrentes pelo pg_cron (`run_due_recurring_tasks`, 04:00 UTC). Login: e-mail e senha ou Google + TOTP. O Firebase saiu do repositório em 25/12/2026: servidor, cliente, pacote e testes. Ficaram só nomes, como `FirestoreService` e `logSanitizedFirebaseError`, que gravam e registram pelo Supabase; não recriar código, variável ou dependência do Firebase.

- Branch principal: `main` — PRs #363–#448 mergeados. **CI verde** (incidente #440→#447 resolvido: E2E realinhado à navegação 7 destinos + code-split `vendor-react`).
- Suíte: **1982 unit + 227 rules + 303 functions + 28 E2E**. Gates de cobertura: **stmts 80 / branches 74 / funcs 78 / lines 83**, contando todo o `src/` desde 25/12/2026 — regra permanente: só ratchetar com ≥0,5% de margem real medida no CI (incidente #382/#383).
- **Pendências: fonte única em [docs/PENDENCIAS.md](docs/PENDENCIAS.md).**
- **Auditorias (concluídas e registradas):**
  - Big Four 2026-07-09 — **8.7/10** ([laudo](docs/audit/AUDITORIA_BIG_FOUR_2026-07-09.md)); M-01/M-02/L-01 fechados; M-03 owner-pending.
  - Externa independente 2026-07-11 — **6,2/10 pré-remediação** ([registro + dossiê de re-auditoria](docs/audit/AUDITORIA_EXTERNA_2026-07-11.md)); **placar 2026-07-15: 13 fechados · 1 parcial (F-09) · 1 aberto (F-15)** — pendências de código zeradas; **solicitar re-auditoria**.
- **Tese de produto:** [docs/product/QUANTUM_FINANCE_TESE_EXTRAORDINARIA_2026-07-09.md](docs/product/QUANTUM_FINANCE_TESE_EXTRAORDINARIA_2026-07-09.md) — fase 1 (Radar de Compras) entregue (#363).
- **Nota de processo:** rodar `npm run typecheck` antes de pushar — vitest/coverage usam esbuild e não type-checam (branded types como `Centavos` escapam localmente).
- Detalhe completo dos ciclos #346–#430 (NFC-e, Cesta, FCM, segurança comercial, remediações): [docs/HISTORICO-FASES.md](docs/HISTORICO-FASES.md).

### Fatos vivos herdados dos ciclos anteriores

- **Offline:** outbox IndexedDB (`src/shared/lib/offlineOutbox.ts`) só para a criação de lançamento. Edição e exclusão sem internet não sobrevivem ao fechamento do app.
- **Auditoria:** gravada no banco, por gatilhos e funções de `supabase/migrations/`. A tela não escreve `audit_logs`.
- **`OnboardingWizard.tsx`** (#342) abre quando `accounts.length === 0 && transactions.length === 0`. **E2E precisa descartá-lo:** helper `e2e/helpers/onboarding.ts` (`dismissOnboardingIfPresent`) nos specs (#345).
- Bundle principal 324 KB + `vendor-react` 188 KB (budget 500 KB/chunk, gate no CI) — split em 2026-07-15; antes o index estava a 499/500 KB.
- Stashes locais podem existir; não são estado canônico da `main`.

## Agente — Contrato de Mutação Confirmada

- **Contrato:** o LLM/chat **nunca** grava; toda mutação atravessa **proposta estruturada** (`ActionProposal` Zod `.strict()`) → **confirmação humana** → função do banco **`execute_agent_action`** (`useAgentAction`). O banco revalida `status==='confirmed'`, grava o lançamento + histórico `origin: 'ai'` + `decisions`, e mantém idempotência por `idempotencyKey`.
- **Ações materializadas:** `register_purchase` à vista (`type: 'saida'`), `register_income` à vista (`type: 'entrada'`), `contribute_to_goal`, `register_debt_payment`, `create_budget` e `register_transfer` (movimenta saldo das 2 contas atomicamente, mesma semântica de `createTransfer`, atrás da flag `VITE_ENABLE_AGENT_ROUTER`).
- **Parcelamento → formulário (decisão de produto fixada):** o Agente registra **apenas compras à vista**; `installments>1` em `register_purchase` é recusado pela função do banco com `code: 'failed-precondition'` + `reason: 'use_installment_form'`. O cliente detecta o erro e abre `TransactionForm` pré-preenchido via `onRegisterPurchase` em `App.tsx` (PR #334). **NÃO duplicar lógica monetária de parcelas no banco.**
- **Intent router:** `geminiIntentClassifier` → `routeIntent` → `ActionConfirmationSheet` → `useAgentAction`, atrás da flag **`VITE_ENABLE_AGENT_ROUTER` (ON em produção desde PR #325)**. Falha no classificador → chat normal (zero regressão).
- **Query enrichment (PR #326):** quando o router retorna `type: 'answer'`, `buildQueryContext` injeta bloco estruturado (saldo, resumo mensal, cashflow ou cartão) antes do prompt Gemini.
- **Contexto de recorrentes (PR #327):** `recurringTasks` passados ao `AIAssistantChat` e incluídos no `FinancialContext` do `GeminiService`.
- **E2E:** `e2e/tests/06-agent-confirmed-mutation.spec.ts` cobre despesa e receita, determinístico, sem LLM real.
- **Doc normativo:** `docs/AI_AGENT_CONFIRMED_MUTATION_FLOW.md` e `docs/AI_TOOL_ROUTER.md`.

## Bloqueios Estruturais (não iniciar sem decisão)

- **NFC-e fetch automático (`fetchNfce`)** — **ADIADO por decisão de produto/segurança do owner (2026-07-04)**, mesmo com o gate SSRF pronto e testado (#355). O fluxo por QR Code/colagem (fase fechada, PRs #352–#356) já entrega o valor sem abrir rede. Não implementar fetch/scraping de SEFAZ sem nova decisão explícita.
- **Open Finance / BACEN** — bloqueado por mTLS/orçamento.
- **Migração automática float→`value_cents`** — segue bloqueada; diagnóstico de 2026-07-04 achou **zero documentos legados** em produção (pendência esvaziada na prática).

## Zonas Proibidas de Alteração

É terminantemente **proibido** alterar os seguintes componentes/regras fora de uma fase própria autorizada:
- A regra dos centavos e o uso obrigatório de `Decimal.js`.
- A validação `Zod strict()` nos payloads.
- O **Modelo A** (escritas e histórico atômicos).
- Trilha de histórico (`history append-only`).
- Política de logs sanitizados (sem PII).
- Idempotência no servidor, RLS e autenticador obrigatório.


**Regras adicionais para features:**
- AppShell/navegação **não pode alterar** migrations e RLS de `supabase/`, schemas, services financeiros, testes, `.env`, `package.json`.
- Design System **não pode alterar** cálculos monetários nem centavos inteiros.
- Toda feature com IA deve declarar: dados usados, ação sugerida, confirmação exigida, evento de auditoria registrado.
- NFC-e por colagem (zero rede) está **entregue**; fetch automático de SEFAZ permanece **adiado** por decisão do owner (2026-07-04) — não implementar sem nova decisão explícita.

## Contratos Críticos Vivos

- `value_cents` é a fonte canônica. `value` legado **nunca** é usado em cálculo financeiro.
- **Proibido:** `Math.round(value * 100)`, `parseFloat`, `Number(value)` ou heurística float.
- **`paidInvoiceMonth`** (YYYY-MM) identifica pagamentos de fatura de cartão em transações `saida`; ausência classifica como cobrança normal do cartão em `calcCardMetrics`.
- **Divisão de parcelas:** proibido `Math.floor(total / n)` — usar padrão modulo-safe: `remainder = total % n; perInstallment = (total - remainder) / n; last = perInstallment + remainder`.
- **Limite efetivo de cartão:** `cardProjection.ts` é o motor puro canônico. `effectiveAvailableCents = max(0, limite − (fatura atual + parcelas futuras))`. Parcelas canceladas (soft-delete) não comprometem o limite.
- **Competência canônica:** `src/shared/lib/competencia.ts` (`computeCompetencia`, regra de mercado `dia >= fechamento`: a compra do dia do fechamento já vai para a próxima fatura; fechamento 29–31 limitado ao fim do mês). **Atenção a duas convenções:** `computeCompetencia` rotula pelo mês de **fechamento/cobrança**; `invoiceCompetenciaForDate` (em `cardProjection.ts`) e `paidInvoiceMonth` rotulam pelo mês de **início** da janela — diferem sempre em exatamente 1 mês, inclusive no dia do fechamento.
- **Modelo A obrigatório:** toda alteração de lançamento grava `transaction_history` na mesma transação do banco; o histórico só cresce.
- `importHash` permanece na transação real. **Proibido** em `audit_logs`, `before`/`after` e history.
- Logs sanitizados obrigatoriamente em `src/` — `console.*` cru bloqueado por `consoleLoggingPolicy.test.ts`.
- Migração automática de float → `value_cents` continua **bloqueada**.
- `value` legado, `uid`, `id`, `createdAt` bloqueados em deltas de history.


## Tipos em `Transaction`

```ts
// Parcelamento
installmentGroupId?:    string;
installmentIndex?:      number;
installmentCount?:      number;
installmentTotalCents?: Centavos;

// Recorrentes
dueMonth?:          number;        // 1–12, anuais
lastExecutedMonth?: string;        // formato YYYY-MM
```

## Orquestração de Modelos (Fable 5 analisa, Opus executa)

**Regra de ouro:** Fable 5 decide → builder (Opus) implementa → Fable 5 revisa o diff → Weliton autoriza merge.

- **Sessão principal = Fable 5 (orquestrador):** planeja, investiga, decide arquitetura e **revisa
  o diff linha a linha antes de qualquer merge**. **Não escreve código** na própria sessão — delega
  ao `builder`. (Rode `/model` e selecione **Fable 5** para a sessão de orquestração.)
- **Executor principal = `builder` — Opus 4.8** (`model: opus`): toda implementação já especificada
  — features, correções de lógica, escrita de testes, aplicar diffs decididos. É o caminho padrão
  de execução neste projeto.
- **Executor auxiliar = `worker` — Sonnet** (`model: sonnet`): **apenas** tarefas puramente
  mecânicas sem nenhuma decisão de código — buscas (`grep`/`glob`), rodar suíte de testes,
  verificar lint. Nenhuma edição de arquivo.
- **Regra crítica de custo:** subagente herda o modelo da sessão. **Sempre fixe `model:` no
  frontmatter** (`opus`/`sonnet`), senão a execução roda ao preço do Fable 5.
- **Guardrails dos executores:** nunca fazem commit/merge (trabalho fica na branch para revisão);
  nunca decidem arquitetura nem tocam lógica financeira/Rules/Functions sem diff já decidido;
  em ambiguidade, **param e perguntam ao orquestrador**.
- Delegação só quando o usuário pedir ou nomear o agente (subagente parte "do zero" e re-deriva
  contexto — é o caminho caro do plano; não disparar para poll de trabalho já rastreado).

## Processo Operacional Permanente

- Read-only antes de implementação.
- PR pequeno (≤5 arquivos por branch).
- Auditoria independente antes de merge.
- Merge squash.
- Atualizar main local após merge.
- Confirmar git status limpo.
- Atualizar `CLAUDE.md` após marco relevante.
- **Deploy:** Vercel (preview por PR e produção a cada merge na `main`).

## Comandos de Validação Padrão

```bash
npm run typecheck
npm run lint
npm run test -- --run
npm run build

# E2E (Supabase local descartável, sem Docker)
bash e2e/local-supabase/start.sh
npm run test:e2e
bash e2e/local-supabase/start.sh stop
```

## Convenções de Commit

- `feat(escopo): descrição`
- `fix(escopo): descrição`
- `chore(escopo): descrição`
- `docs(escopo): descrição`
- Escopos comuns: `transactions`, `agent`, `cards`, `import`, `audit`, `ci`, `functions`, `config`, `security`.

## Política de Observabilidade e Logging

1. **Console cru é PROIBIDO em `src/`:** `console.error`, `console.log`, `console.debug`, `console.trace` não devem ser usados. `console.warn` e `console.info` apenas com `import.meta.env.DEV` ou exceção arquitetural documentada.

2. **Erros do banco e fluxos sensíveis:** usar obrigatoriamente `logSanitizedFirebaseError` (ou `sanitizeErrorForLog`). **NUNCA** logar: objeto bruto do erro, stack trace, `uid`, paths `users/{uid}`, payload financeiro (valores/descrições), deltas `before`/`after`, `importHash`, prompts/respostas de IA, tokens ou segredos.

3. **Guarda automática (Vitest):** `src/__tests__/consoleLoggingPolicy.test.ts` varre o código e falha o CI em violações. Novas exceções exigem justificativa técnica explícita no código do teste. Exceção granular permitida em `useTransactions.ts` apenas para: `[SyncQueue] operação descartada após tentativas`.

4. **Privacidade do `importHash`:** permanece na transação real para deduplicação; **proibido** em `audit_logs` (bloqueado no banco) e em deltas de histórico (`before`/`after`).

5. **Modelo A não relaxado:** a política de logging não altera o requisito de histórico gravado na mesma operação.

**Checklist para novas implementações:**
- Antes de criar `console.*`, prefira o helper sanitizado central.
- Log de depuração local: envolva em `if (import.meta.env.DEV)`.
- Rodar `npm run test -- --run` para validar política de logging.


## Modelo A — Explicação Técnica

Todo UPDATE de `transactions/{txId}` exige:
- Campo `_lastOpId` no payload, apontando para `history/{_lastOpId}` criado **no mesmo `writeBatch`**.
- As Rules validam com `existsAfter(history/{_lastOpId})` e `getAfter(...)`.
- History pré-existente **não pode** ser reutilizado como `_lastOpId`.
- UPDATE sem `_lastOpId` válido é rejeitado pelas Rules antes de persistir.

**Matriz action/origin permitida:**

| action | origin |
|---|---|
| `UPDATE` | `manual` |
| `UPDATE` | `ai` |
| `UPDATE` | `reconcile` |
| `SOFT_DELETE` | `manual` |
| `BULK_UPDATE` | `bulk` |
| `UNDO_BULK_UPDATE` | `bulk` |

Combinações fora desta matriz são rejeitadas pelas Rules.

**Proteções preservadas:**
- `importHash` imutável; não pode vazar em `before`/`after`.
- `value` legado bloqueado em delta de history.
- `uid`/`id` bloqueados em delta de history.
- `createdAt` imutável na transaction.
- `_lastOpId` sem history pareado no batch → bloqueado por `existsAfter`.

## Diretrizes e Documentos de Referência

- **Documento Mestre:** `docs/product/QUANTUM_FINANCE_VISAO_ESTRATEGICA_2_0.md`
- **Política IA Copilot:** `docs/product/POLITICA_COPILOT_IA_QUANTUM_2026-06-12.md` — todo PR com IA deve declarar: dados usados, auditoria, idempotência, sessão com autenticador, Zod, centavos, fallback de baixa confiança.
- **Arquitetura UI/UX:** `docs/UI_UX_ARCHITECTURE.md` — sem `react-router`, navegação por `currentPage`/`NavigationContext`; sem migrar libs de gráficos.
- **Agente — fluxo de mutação:** `docs/AI_AGENT_CONFIRMED_MUTATION_FLOW.md`
- **Intent router:** `docs/AI_TOOL_ROUTER.md`
- **Threat Model NFC-e:** `docs/product/THREAT_MODEL_COMPRAS_INTELIGENTES_NFCE_2026-06-12.md`
- **LGPD/RIPD:** `docs/RIPD.md`
- **Histórico de fases e PRs:** [docs/HISTORICO-FASES.md](docs/HISTORICO-FASES.md)
- **Decisões arquiteturais:** [docs/DECISOES-ARQUITETURA.md](docs/DECISOES-ARQUITETURA.md)

## Referência Rápida de Arquivos Críticos

| Arquivo | Responsabilidade |
|---|---|
| `src/features/transactions/TransactionsManager.tsx` | Listagem, filtros, relatório mensal, parcelamentos |
| `src/hooks/useTransactions.ts` | Hook central de CRUD/paginação/import/sync-queue |
| `src/shared/services/FirestoreService.ts` | Ponto único de gravação de lançamentos, transferências e parcelas (Supabase; o nome é antigo) |
| `src/features/transactions/ReconciliationEngine.tsx` | Modal de reconciliação interativa |
| `src/features/transactions/ImportButton.tsx` | Fluxo de importação CSV/OFX/PDF |
| `src/features/transactions/TransactionForm.tsx` | Formulário de criação/edição + toggle parcelamento |
| `src/components/TransactionHistoryDrawer.tsx` | Drawer de histórico por transação |
| `src/hooks/useTransactionHistory.ts` | Hook de histórico por transação |
| `src/hooks/useAuditLogs.ts` | Hook de logs globais |
| `src/components/AuditTimeline.tsx` | Timeline global de auditoria |
| `src/components/FinancialHealthScore.tsx` | Score 0-100 com 4 pilares financeiros |
| `src/components/GoalsPanel.tsx` | Metas de poupança com progresso animado |
| `src/hooks/useGoals.ts` | CRUD em tempo real de `goals` |
| `src/components/OnboardingWizard.tsx` | Wizard de primeira experiência (accounts=0 && transactions=0) — PR #342 |
| `src/utils/exportCSV.ts` | `computeMonthlyReport` + `generateMonthlyReportCSV` |
| `src/lib/purchaseSimulator.ts` | Motor puro de simulação de compra (zero I/O, zero float) |
| `src/lib/debtStrategy.ts` | Motor de estratégia de quitação (avalanche/bola-de-neve). **Não existe `debtPlanner.ts`** |
| `src/lib/debtMath.ts` | Contas puras de dívida: `debtInstallment`, `calcMonthlyPaymentCents`, próximo vencimento |
| `src/hooks/useDebts.ts` | Tipos e CRUD de `debts` |
| `src/lib/insightsEngine.ts` | Motor unificado de insights |
| `src/lib/cardProjection.ts` | Motor de projeção de faturas e limite efetivo |
| `src/shared/lib/competencia.ts` | `computeCompetencia` — regra canônica `dia >= fechamento` |
| `src/features/debts/DebtModule.tsx` | Tela de dívidas. Gravações em `useDebtActions.ts`, cadastro em `debtForm.ts`, totais em `debtSummary.ts`, pagamentos em `debtPayments.ts`; toda janela usa `DebtDialog.tsx` |
| `src/features/simulation/PurchaseSimulator.tsx` | UI do simulador de compra com veredito |
| `src/features/calendar/CalendarPage.tsx` | Calendário mensal: recorrentes, faturas, metas |
| `src/features/shopping/ShoppingPage.tsx` | Página principal de Compras Inteligentes |
| `src/features/shopping/hooks/useShoppingLists.ts` | CRUD real-time de listas de compras |
| `src/features/shopping/hooks/usePriceObservations.ts` | Histórico de preços por produto/loja |
| `src/features/ai-agent/ActionConfirmationSheet.tsx` | Confirmação humana do Agente |
| `src/hooks/useAgentAction.ts` | Ponte da tela para `execute_agent_action` |
| `src/features/ai-agent/intentRouter.ts` | Roteador de intenções do Agente |
| `src/features/ai-agent/geminiIntentClassifier.ts` | Classificador Gemini injetável/testável |
| `src/features/ai-agent/proposalPresentation.ts` | Helper puro de apresentação de propostas |
| `src/shared/types/money.ts` | Tipo `Centavos`, `toCentavos`, `formatBRL`, Decimal.js |
| `src/shared/schemas/financialSchemas.ts` | Schemas Zod para transações |
| `src/shared/schemas/agentSchemas.ts` | `ActionProposal` Zod `.strict()` + `AGENT_INTENTS` |
| `src/shared/lib/firebaseErrorHandling.ts` | `logSanitizedFirebaseError` + `FIREBASE_ERROR_OPERATIONS` |
| `playwright.config.ts` | Config E2E: Chromium, build de produção contra o Supabase local |
| `e2e/tests/` | Suítes E2E das telas e fluxos ([lista](e2e/README.md)) |

## Hooks Presentes

`useAccounts`, `useAgentAction`, `useAppLogic`, `useAuditLogs`, `useBudgets`, `useCategories`, `useCategoryRules`, `useCreditCards`, `useFinancialData`, `useFinancialKPIs`, `useFinancialMetrics`, `useForecast`, `useGoals`, `useImportActions`, `useInsightsEngine`, `useModalState`, `usePriceObservations`, `useRecurring`, `useShoppingLists`, `useTransactionActions`, `useTransactionHistory`, `useTransactions`, `useTransactionsPagination`
