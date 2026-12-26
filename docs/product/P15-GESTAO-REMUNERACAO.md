# P15 — Gestão de Remuneração: especificação e checklist executável

Recuperado do PR #908 em 15/12/2026 e integrado pelo #954 em 16/12/2026. O roteiro abaixo descreve o escopo completo. Consulte [Pendências](../PENDENCIAS.md) para o histórico das entregas.

**Estado em 16/12/2026 (leia antes do checklist):**

- Já no ar: destino próprio no menu e na busca rápida (#955, D1); conferência local de contracheque e ficha anual, revisão de descontos, comparação, relatórios e resumo do IR (#927–#979); importação por botão (#957).
- O histórico mensal foi implementado pelo #960 com outro esquema: `payroll_sources`, `payroll_monthly_records` e `payroll_rubric_entries`, com portão `payroll_write_control` no banco e `VITE_ENABLE_PAYROLL_SAVE` no app. A seção 3 abaixo é o desenho original e **não** descreve o banco atual. Homologação e ativação: [P15-HISTORICO-FOLHA-HOMOLOGACAO.md](P15-HISTORICO-FOLHA-HOMOLOGACAO.md).
- Gravação autorizada pelo dono em 16/12/2026: portão do banco ligado com as tabelas vazias; portão do app ligado por PR próprio no `.env.production`. Reversão sem apagar dados: `enabled = false` e remover a variável.
- Conciliação com Movimentações, Dívidas e demais integrações (seção 7) continuam pendentes.
- **17/12/2026:** o dono respondeu D2–D5 (seção 8) e o checklist da seção 9 foi sincronizado com o que já está no ar. Nenhum item pendente está mais bloqueado por decisão.

> **Para qualquer IA que for executar:** leia este arquivo inteiro e o `CLAUDE.md` antes de tocar no código. Execute **um item por PR**, na ordem do checklist, sem pular portões. Itens marcados 🚧 dependem de decisão do dono (seção 8): se a decisão ainda estiver em aberto, **pare e pergunte**; não decida sozinho. Ao terminar um item, marque `[x]` com número do PR e SHA publicado, e atualize a seção de retomada de `docs/PENDENCIAS.md`.

## 1. Decisão de produto

O módulo **Gestão de Remuneração** importa o contracheque em PDF (RHNet, Governo de Goiás) e guarda cada rubrica por competência. Ele é a fonte oficial da renda no Quantum e alimenta os demais módulos. O nome "Folha de pagamento" foi descartado pelo dono.

- **A única entrada é o PDF do contracheque.** Não há digitação de rubricas fora da prévia de importação.
- **O módulo não calcula a folha.** Registra o que a fonte pagadora pagou e descontou, confere os totais e o IR pela lei, e mostra painel e relatórios.
- **Invariante: o caixa é o líquido; o resto é competência.** Em Movimentações só entra o líquido. Bruto, descontos e rubricas ficam no módulo e abastecem os outros módulos como informação, sem duplicar lançamentos.

## 2. Escopo

| Entra | Fica de fora |
| --- | --- |
| Importar o PDF do RHNet, lido no navegador | Calcular a folha |
| Rubricas por competência: proventos, descontos, quantidade e parcelas ("72 de 95") | Enviar o PDF ao servidor ou guardá-lo |
| Conferência: soma das rubricas = totais do PDF; IR recalculado pela lei | Nome, CPF, PIS, identidade, matrícula e vínculo |
| Painel, histórico por rubrica e relatórios | Integração direta com o RHNet (sem API pública; proibida raspagem) |
| Ligação com Movimentações, Dívidas, IR, Planejamento, Projeção/Gêmeo, Hoje, Calendário, IA/Análises e Governança | Outros layouts de contracheque (depois, com o mesmo contrato `layout`) |

Correção manual de uma rubrica só é permitida na prévia, antes de salvar, e grava `adjusted = true`.

## 3. Modelo de dados (Supabase)

Quatro tabelas e um histórico, todos com `user_id uuid not null default auth.uid()`, RLS "só o dono" no mesmo padrão de `20261120000002_planejamento.sql`, valores em `bigint` de centavos, `created_at` imutável e `updated_at` pelo servidor.

| Tabela | Campos |
| --- | --- |
| `payroll_sources` | `id`, `name` (1–80), `layout` (`'rhnet-go'`), `regime` (`'militar'`, `'civil'`), `account_id` (FK `accounts`, nullable), `pay_day` (1–31, nullable), `active` |
| `payslips` | `id`, `source_id`, `competencia` (`^\d{4}-(0[1-9]\|1[0-2])$`), `kind` (`'mensal'`, `'13'`, `'complementar'`), `gross_cents`, `deductions_cents`, `net_cents`, `irrf_base_cents`, `irrf_dependents`, `file_hash` (64 hex), `status` (`'conferido'`, `'divergente'`), `net_transaction_id` (FK `transactions`, nullable), `idempotency_key` |
| `payslip_items` | `id`, `payslip_id` (FK, `on delete cascade`), `position` (ordem no PDF), `code` (6 dígitos), `description` (1–200), `quantity` (texto curto), `value_cents` (> 0), `nature` (`'provento'`, `'desconto'`), `class` (seção 4), `installment_index`, `installment_count`, `debt_id` (FK `debts`, nullable), `adjusted` |
| `payroll_rubrics` | `id`, `source_id`, `code`, `description`, `class`, `ir_treatment` (`'tributavel'`, `'exclusivo'`, `'isento'`, `'retido'`, `'deducao'`, `'nenhum'`), `category` (categoria do Quantum), `first_seen`, `last_seen` (competências) |
| `payslip_history` | Append-only: `payslip_id`, `action` (`'IMPORT'`, `'REPLACE'`, `'RECLASSIFY'`), `origin`, `created_at`. Sem valores, sem descrições (política de logs) |

Restrições obrigatórias:

- `unique (user_id, source_id, competencia, kind)` em `payslips` e `unique (user_id, file_hash)`.
- `check (gross_cents - deductions_cents = net_cents)` em `payslips`.
- `unique (user_id, source_id, code)` em `payroll_rubrics`.
- Índices: `payslips (user_id, competencia desc)`, `payslip_items (payslip_id, position)`.
- Nenhuma coluna para nome, CPF, PIS, identidade, matrícula ou vínculo. Um teste deve falhar se alguma surgir.

## 4. Classes de rubrica

A classe decide o destino de cada valor. Ordem de resolução: cadastro do usuário em `payroll_rubrics` → regras por descrição (abaixo) → `outro` (destacado para revisão).

| Classe | Regra pela descrição (sem acento, maiúsculas) | Natureza | IR | Destino |
| --- | --- | --- | --- | --- |
| `decimo` | `13 SAL`, `DECIMO TERCEIRO`, `GRATIFICACAO NATALINA`, sem `ADIANTAMENTO` | provento | exclusivo | IR, Calendário |
| `adiantamento_13` | `ADIANTAMENTO` + 13º | qualquer | nenhum | Painel |
| `indenizatoria` | `INDENIZ`, `AUX.`, `AUXILIO`, `ABONO FARDAMENTO`, `DIARIA`, `AJUDA DE CUSTO`, `SERV. EXTRAORDINARIO - AC4` | provento | isento | Painel, Projeção |
| `remuneracao` | demais proventos (ex.: `SUBSIDIO EFETIVO`) | provento | tributável | IR, Planejamento |
| `irrf` / `irrf_13` | começa com `IRRF` ou `IMPOSTO DE RENDA` (13º se tiver marca de 13º) | desconto | retido | IR |
| `previdencia` / `previdencia_13` | `PENSAO E INATIVIDADE`, `PREVIDENCI`, `GOIASPREV`, `RPPS`, `INSS` | desconto | dedução | IR, Patrimônio |
| `pensao_alimenticia` | `PENSAO ALIMENT` | desconto | dedução | IR |
| `saude` | `IPASGO`, `PLANO DE SAUDE`, `UNIMED` | desconto | despesa médica | IR, Análises |
| `consignado` | `EMPRESTIMO`, `CONSIGN`, `CARTAO` | desconto | nenhum | Dívidas, Calendário |
| `associacao` | `UNIMIL`, `FAS -`, `ASSOCIACAO`, `SINDICATO` | desconto | nenhum | Análises, Orçamentos |
| `outro` | o que não se encaixar (ex.: `FARDAMENTO`) | qualquer | nenhum | Painel (revisão) |

Mudar a classe de uma rubrica no cadastro vale para as competências seguintes e grava `RECLASSIFY` no histórico. Competências já importadas não mudam.

## 5. Importação do PDF (contrato do leitor)

1. **Leitura no navegador**, no `parserWorker` existente com `pdfjs-dist` (`getTextContent`, com `transform[4]`/`transform[5]` como x/y de cada item). O PDF não sai do aparelho e não é guardado. Calcular `file_hash` (SHA-256, `crypto.subtle`) antes de descartar os bytes.
2. **Leitor do layout `rhnet-go`**, função pura `parseRhnetPayslip(items) → PayslipDraft`, portada de [`contracheque.mjs` da Calculadora AC4 v103](https://github.com/calculadora-ac4-pmgo/calculadora-ac4-pmgo.github.io/blob/a1a0c18bc301b690e21c60b83c6786ad55e1f722/js/modules/contracheque.mjs) (função `interpretarContracheque`):
   - Campos por rótulo: o valor está na mesma coluna (`|x − x_rótulo| < 1`) e 6 a 16 pontos abaixo. Rótulos lidos: `Referência`, `Cargo`, `Regime Jurídico`, `Sit. Func.`, `Rendimentos`, `Descontos`, `Líquido`, `Base IRRF`, `Dependentes IRRF`, `Nome Órgão`.
   - **Proibido ler** `Nome Servidor`, `CPF`, `PIS/PASEP`, `Cart. Identidade`, `Vínculo`. Eles não podem chegar ao `PayslipDraft`.
   - Rubrica: texto na coluna esquerda (x < 120) casando `^(\d{6})\s+(.+)$`. Linha seguinte na mesma coluna, até 13 pontos abaixo e sem código, continua a descrição (ex.: `EMPRESTIMO 01 - LEI` + `22.449`).
   - Valor: x ≥ 600, formato `^-?[\d.]*\d,\d{2}$`; quantidade: 330 ≤ x < 600, formato `\d+(\.\d+)?` ou `\d+ de \d+`. Cada um vai para a rubrica cuja faixa vertical o contém.
   - Valores convertidos com `parseImportedMoneyToCentavos`. Nunca `parseFloat`.
3. **Proventos × descontos:** proventos são o prefixo de rubricas cuja soma é igual a `Rendimentos`; o restante são descontos e deve somar `Descontos`. Sem prefixo exato → erro explícito, sem gravação.
4. **Classificação** pela seção 4.
5. **Conferência:** `gross − deductions = net`; IRRF do mês e do 13º recalculados pela Lei nº 9.250/1995 com a Lei nº 15.270/2025 (motor portado de [`ir.mjs`](https://github.com/calculadora-ac4-pmgo/calculadora-ac4-pmgo.github.io/blob/a1a0c18bc301b690e21c60b83c6786ad55e1f722/js/modules/ir.mjs) e [`ir-normas.mjs`](https://github.com/calculadora-ac4-pmgo/calculadora-ac4-pmgo.github.io/blob/a1a0c18bc301b690e21c60b83c6786ad55e1f722/js/modules/ir-normas.mjs), da mesma versão da Calculadora, PR #118). Tributável do mês = `Base IRRF + previdência + pensão alimentícia + dependentes × dedução por dependente`. Resultado: `conferido` (diferença ≤ 1 centavo) ou `divergente` com o valor da diferença.
6. **Prévia** com competência, totais, rubricas por classe, rubricas novas destacadas, diferença para o mês anterior e as ações nos outros módulos. Cancelar não grava nada.
7. **Gravação atômica** pela RPC `import_payslip(payload jsonb)` (`security definer`, `search_path` fixo, MFA como as RPCs atuais): contracheque, rubricas, cadastro, histórico, transação do líquido e andamento dos consignados numa transação, com `idempotency_key`. Payload validado por Zod `.strict()` no cliente e revalidado no banco.

**Caso de aceitação:** um contracheque fictício com proventos, descontos, base do IRRF e dependentes coerentes, em que totais e IRRF do mês e do 13º saem `conferido` ao centavo. Nos testes e documentos do repositório use só valores fictícios (decisão D6); valores reais e o PDF real não entram no repositório.

## 6. Telas

Quatro abas: **Painel**, **Contracheques**, **Rubricas**, **Relatórios**. Botão "Importar contracheque" fixo no topo do módulo. Seguir `docs/UI_UX_ARCHITECTURE.md` (navegação por `currentPage`, sem `react-router`, Recharts).

- **Painel:** bruto, descontos, líquido e variação mensal; selo do último contracheque; comprometimento dos consignados sobre a margem consignável (35% do subsídio); evolução de 12 meses (líquido e bruto); composição do bruto (IR, previdência, saúde, consignados, associações, líquido); renda variável (AC4 e indenizações); empréstimos (parcela, "x de y", mês previsto da última, valor liberado ao terminar); alertas (rubrica nova, rubrica que sumiu, desconto que mudou, IR divergente, empréstimo terminando).
- **Contracheques:** lista por competência, mais recente primeiro, com totais e selo; detalhe com rubricas por classe, conta do IR e comparação com o mês anterior.
- **Rubricas:** cadastro (código, descrição, classe, destino) e histórico de cada rubrica.
- **Relatórios:** informe anual por tratamento no IR; uma rubrica ao longo dos meses; consignados; exportação CSV (PDF quando o PR 13 de exportação existir).
- Modo privacidade remove valores do DOM e da árvore de acessibilidade, como na P14.

## 7. Integração com os módulos

Só **Movimentações** e **Dívidas** recebem gravações, sempre confirmadas na prévia. Os demais só leem.

| Módulo | Recebe | Como |
| --- | --- | --- |
| Movimentações e Contas | Líquido como `entrada`, categoria Salário, `source = 'pdf'`, `import_hash = file_hash` | Na RPC; `payslips.net_transaction_id`. Se já houver crédito igual no extrato (OFX) na conta da fonte, vincula e concilia, sem lançar de novo |
| Dívidas | Cada consignado: parcela e parcelas pagas ("72 de 95") | 🚧 D3. Primeira vez: propõe criar `debts` (`category = 'emprestimo'`, `installments`, `paid_installments`); depois atualiza `paid_installments` |
| Módulo IR | Tributável (`salario`), 13º (`exclusiva`), isentos, IRRF retido, previdência, saúde | `irEngine` passa a ler `payslips`/`payslip_items` além das transações; entra a simulação do ajuste anual |
| Planejamento e Orçamentos | Renda base e margem consignável livre | Leitura do último contracheque `conferido` |
| Hoje | Próximo pagamento e selo | Cartão novo; não alterar o contrato da P14 |
| Projeção e Gêmeo | Renda prevista pelo último líquido, 13º em dezembro, fim de consignados | Entrada nova no motor, sem trocar fórmulas; ausência de contracheque = "sem base", nunca zero |
| Calendário | Dia do pagamento e mês da última parcela de cada consignado | Eventos derivados, sem gravação |
| IA e Análises | Agregados (líquido, descontos por classe, comprometimento) | IA só com consentimento (`AiConsentGate`); nunca rubrica a rubrica |
| Governança e LGPD | Eventos `IMPORT_PAYSLIP`, `REPLACE_PAYSLIP`, `RECLASSIFY_RUBRIC` | Linha do tempo sem valores; tabelas novas em `EXPORTABLE_SUBCOLLECTIONS`/exportação e na exclusão de conta; atualizar `docs/RIPD.md` |

## 8. Decisões do dono

Registre a resposta aqui antes de executar o item que depende dela.

| # | Decisão | Recomendação | Resposta do dono | Bloqueia |
| --- | --- | --- | --- | --- |
| D1 | Lugar no menu | Módulo próprio | Aprovado em 15/12/2026; entregue pelo #955 | R6 |
| D2 | Lançar o líquido em Movimentações | Sugerido e marcado na prévia; o usuário confirma; se já veio no extrato, só vincula | **Aprovada a recomendação** (17/12/2026) | R4, R9 |
| D3 | Consignados em Dívidas | Propor criar no 1º contracheque; atualizar parcelas pagas sozinho depois; saldo devedor pedido ao usuário | **Aprovada a recomendação** (17/12/2026) | R10 |
| D4 | Dia do pagamento | Informado na fonte pagadora; o vínculo com o extrato corrige a data real | **Aprovada a recomendação** (17/12/2026) | R4, R12 |
| D5 | Importar vários PDFs de uma vez (histórico do ano) | Sim, em fila, cada um com a sua conferência | **Aprovada a recomendação** (17/12/2026) | R5 |
| D6 | Contracheque de teste | Valores fictícios no repositório público | **adotada** (13/12/2026) | — |

## 9. Checklist executável

Regras para todos os itens: branch própria, **no máximo 5 arquivos**, uma responsabilidade; `npm run typecheck`, `npm run lint`, `npm run test -- --run` e `npm run build` verdes; testes SQL/RLS quando houver migration; PR com escopo, testes e riscos; merge squash só com autorização do dono; deploy conferido pelo SHA no [domínio oficial](https://quantum-finance-pi.vercel.app/). Migration **não** é aplicada no banco hospedado sem janela autorizada pelo dono.

**Roteiro concluído em 23/12/2026.** O que falta no projeto está só em [Pendências](../PENDENCIAS.md).

Estado sincronizado em 17/12/2026 com a `main` em `d4ff040`. Os itens marcados foram entregues com outro recorte de PRs; o esquema real do banco é o do #960 (`payroll_*`), não o da seção 3. O que sobrou de cada item parcial virou um item novo, logo abaixo, para ser feito um por PR.

### Fase Alfa · base (sem tela)

- [x] **R0 · ADR.** Registrar em `docs/DECISOES-ARQUITETURA.md` a decisão do módulo (seções 1 e 7), o esquema real do #960 com seus dois portões (`payroll_write_control` e `VITE_ENABLE_PAYROLL_SAVE`) e as respostas D1–D6. Pronto quando: ADR mesclado. **Entregue** (23/12/2026): seção "Remuneração" em `docs/DECISOES-ARQUITETURA.md`.
- [x] **R1 · Banco.** Entregue com outro esquema pelo #960 (`be474ab`): `payroll_sources`, `payroll_monthly_records`, `payroll_rubric_entries` e portão `payroll_write_control`; migrations `20261216045900`, `20261216050000` e `20261216060000`, aplicadas em produção em 16/12.
- [x] **R2 · Leitor RHNet.** Contracheque mensal no #916 (`dcc1718`) e ficha anual no #922 (`8d68582`), lidos só no aparelho; testes com PDF fictício.
- [x] **R3 · Classificação, conferência e IR.** Conferência de totais no #916; classificação dos descontos no #921 (`f459dfc`) e dos proventos no #929 (`176eb86`); motor do IR 2026 com vetores oficiais no TX01 (#1003 `94bbf71`, #1006 `8ae6abd`).
- [x] **R4 · Gravação.** Folha validada gravada com histórico mensal pelo #960 e ligada em produção pelo #998 (`e9d92a8`). **Não** cria a transação do líquido: isso é o R9.

### Fase Beta · o módulo

- [x] **R5 · Importação com prévia.** #916 e botão Importar PDF no #957 (`c2f1baa`); cancelar não grava.
- [x] **R5b · Vários PDFs em fila (D5).** Escolher vários contracheques de uma vez; cada um passa pela própria conferência e prévia; um PDF com erro não bloqueia os outros; nada grava sem confirmação de cada folha. Pronto quando: teste com três PDFs fictícios, um deles inválido. **Entregue** (23/12/2026): `PayrollBatchImport.tsx`, com teste de três PDFs fictícios, um deles inválido.
- [x] **R6 · Painel.** Item próprio no menu (#955 `91a626e`, D1) e visual do painel (#996 `a580d5f`).
- [x] **R7 · Contracheques e rubricas.** Comparação de duas competências (#918 `50b387a`), conferência ficha × contracheque (#930 `126f4d8`) e histórico salvo (#960).
- [x] **R7b · Variação do líquido no histórico.** Explicar em reais a variação entre competências comparáveis salvas; mensal, complementar e 13º separados; retificação e reenvio distinguidos; desconto que some não é quitação. **Entregue** (23/12/2026): `SavedPayrollChange.tsx`. O leitor só aceita folha mensal; complementar continua fora, e o 13º é separado pelo nome da rubrica.
- [x] **R8 · Relatórios da ficha anual.** Filtros e CSV local (#926 `ea5f816`), PDF do recorte (#927 `be35474`), análise de variação (#923 `16f721b`).
- [x] **R8b · Relatórios do histórico.** Filtrar o histórico salvo por competência e rubrica; regular, extra e 13º separados; exportação só por ação explícita e sem dados cadastrais; CSV com a proteção de `exportCSV.ts`. **Entregue** (23/12/2026): relatório do ano salvo com os mesmos filtros e arquivos da ficha em PDF.

### Fase Gama · integrações de dinheiro

- [x] **R9 · Movimentações e conciliação (D2, D4).** Na prévia, o líquido vem sugerido e marcado; o usuário confirma antes de lançar. Se já houver crédito igual no extrato (OFX) da conta da fonte, o módulo só vincula. A data vem do dia de pagamento cadastrado na fonte e passa a ser a do extrato quando houver vínculo; competência e data do depósito ficam separadas. Pronto quando: no caso fictício (bruto 500.000, descontos 100.000 centavos) existe um único crédito de 400.000; vínculo ambíguo pede escolha; retificação, complementar e 13º testados. **Entregue** (17/12/2026): `payrollNetLaunch.ts` (decisão pura + testes do caso fictício) e `PayrollNetLaunch.tsx` no histórico da folha. Conta e dia do pagamento lembrados por fonte no aparelho; procura crédito igual ±5 dias na conta; um ou vários → a pessoa escolhe; chave de idempotência `payroll-net-<id da folha>` impede lançamento duplo; competência já lançada com outro valor → pergunta se é retificação (ajustar) ou complementar/13º (lançar adicional). Vínculo explícito com o lançamento do extrato (sem gravar novo) fica só como confirmação na tela: não há campo de vínculo no banco sem migração.
- [x] **R10 · Dívidas (D3).** No primeiro contracheque com consignado, propor criar a dívida (`category = 'emprestimo'`, parcelas e parcelas pagas do "x de y"), pedindo o saldo devedor ao usuário. Nos meses seguintes, atualizar `paid_installments` sozinho. Empréstimo que some gera alerta e nunca dá baixa automática. Pronto quando: os três casos testados com dados fictícios. **Entregue** (17/12/2026): `payrollLoans.ts` (puro; os três casos testados com dados fictícios) e `PayrollLoansSync.tsx` na prévia do contracheque (atrás de `VITE_ENABLE_PAYROLL_SAVE`). Consignado = desconto com quantidade "x de y"; vínculo pelo marcador `(rubrica NNNNNN)` no nome da dívida; 1ª parcela estimada = competência − (x − 1) meses; total = parcela × y; juros opcionais. Parcelas pagas só sobem; contracheque fora do prazo da dívida não gera alerta.
- [x] **R11 · Módulo IR.** Aba "Imposto de Renda" dentro de Remuneração (#1004 `b54e9d8`), ajuste anual 2026 (#1003), planejamento, guia e monitor de fontes (#1007 `f73bf6a`). Pendências do TX01 seguem em `docs/PENDENCIAS.md`.

### Fase Delta · integrações de visão

- [x] **R12 · Hoje, Planejamento, Projeção, Gêmeo e Calendário (D4).** Cada um lê a última folha salva e conferida: renda prevista pelo líquido, 13º em dezembro, fim dos consignados e dia de pagamento da fonte. Sem folha salva, mostrar "sem base", nunca R$ 0; Gêmeo e Hoje não descontam de novo o que já é líquido; fórmulas existentes inalteradas. **Entregue** (23/12/2026): `payrollReference.ts`. A folha é referência ao lado dos números; não entra em saldo, projeção ou "Posso gastar".
- [x] **R13 · IA e LGPD.** Feito: chat da IA responde imposto com o motor (#1005 `1d514d5`); folha na cópia e na exclusão de dados (#960). Falta: contexto da IA com agregados da folha (só com consentimento, nunca rubrica a rubrica) e a seção da folha no `docs/RIPD.md`. **Entregue** (23/12/2026): `payrollChat.ts` responde no aparelho e nada vai ao provedor; seção da folha no RIPD.

## 10. Limites

Sem dados reais nos testes; sem serviços pagos; sem raspagem do RHNet; sem migrations no banco hospedado fora de janela autorizada; não alterar zonas proibidas do `CLAUDE.md`, a P14 nem motores já homologados além do que cada item descreve.
