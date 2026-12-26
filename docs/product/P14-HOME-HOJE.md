# P14 — Home “Hoje”: especificação de produto e homologação

**Status:** especificação aprovada para execução em etapas. Modelo puro e protótipo isolado foram integrados; a Home publicada ainda não foi substituída. O checklist de retomada e o estado das entregas ficam em [Pendências](../PENDENCIAS.md). A versão de referência é a [Home publicada no ciclo P9](https://github.com/welitonsp/quantum-finance/blob/1f21fa2a4cace651df1a22aef1c917319b4fe5fb/src/components/DashboardContent.tsx); não tratar esta especificação como descrição do aplicativo atual.

## Decisão de produto

A primeira tela pós-login é **Hoje**, não Extrato, Categorias ou um score. Em cinco segundos a pessoa deve entender **quanto tem disponível agora, se o mês fecha no positivo e se precisa agir antes disso**. Máximo de cinco grupos de métricas, com caixa no alto à esquerda. Um alerta crítico, quando existir, informa a primeira data de falta de caixa e abre os compromissos relevantes. Extrato, categorias, score, IA e metas são detalhamento, não concorrentes da primeira dobra.

## Contrato proposto para os indicadores

| # | Indicador | Cálculo e apresentação |
|---|---|---|
| 1 | **Caixa livre hoje / no fim do mês** | Hoje = saldos já liquidados e utilizáveis menos bloqueios e valores segregados, inclusive reserva de emergência quando incluída nesses saldos. Sem limite de crédito ou receita pendente. Fim do mês = caixa livre atual + entradas confirmadas ainda não recebidas − contas em aberto que vencem até o fechamento, incluindo atrasadas − gastos variáveis futuros ainda não contemplados nas contas. Não projetar sobre um saldo já líquido dessas mesmas obrigações. Sem base para gasto variável, rotular “Após contas cadastradas” e não “Projeção”. Uma fatura entra uma vez no caixa. Exibir o primeiro dia negativo mesmo se a projeção de fechamento for positiva. |
| 2 | **Fluxo de caixa do mês, antes de aportes** | Receitas efetivamente recebidas − pagamentos efetivamente liquidados, mesmo período. Inclui faturas e parcelas pagas; não conta transferências internas, aplicações, resgates e entradas de empréstimo. Não equivale à variação do saldo bancário. Na Dobra 2: ritmo = gasto variável de consumo reconhecido ÷ dias decorridos; referência = (orçamento variável − gasto reconhecido) ÷ dias restantes, quando a base for válida. Informar a janela quando usar histórico, sem extrapolar poucos dias como certeza. |
| 3 | **Taxa de poupança / aportes líquidos** | Por competência: 100 × (renda líquida reconhecida − consumo, juros e taxas reconhecidos) ÷ renda líquida reconhecida. Sem renda positiva conhecida, “Sem base”. A compra no cartão não volta a contar no pagamento; principal da dívida, transferências, aportes e valorização não são consumo. Aportes líquidos = aportes − resgates, no detalhe, sem variação de mercado. Não chamar sobra de dinheiro investido. |
| 4 | **Reserva em meses / comprometimento** | Reserva líquida dedicada ÷ custo mensal essencial de referência. Base proposta: mediana de três meses completos válidos, com obrigações essenciais contadas uma vez. Comprometimento = 100 × (fixos + serviço obrigatório das dívidas sem sobreposição) ÷ renda líquida mensal recorrente de referência. Para renda variável, propor mediana de três meses completos válidos; exibir a base. Sem base positiva válida, “Sem base”. Não usar limite de cartão nem tratar este índice como DTI bancário. |
| 5 | **Patrimônio líquido** | Ativos acompanhados − passivos pendentes, ambos na mesma data. Reserva é ativo, mas não caixa livre; não recontar parcelas já incluídas no principal. MoM = (PL do último fechamento − PL do fechamento anterior) ÷ PL anterior × 100, só com fechamentos comparáveis e base anterior positiva. Em cruzamento de zero, usar variação nominal. Cobertura incompleta: “Patrimônio acompanhado”. Sparkline só com histórico comparável. |

**Invariante:** caixa é liquidação; poupança e ritmo de consumo têm outra base. O nome `saldoProjetadoCents` em [burnRate.ts](../../src/lib/burnRate.ts) hoje representa receitas menos gasto de consumo projetado, não caixa bancário projetado. Verificar semântica dos motores por backend e não reutilizar nomes genéricos por conveniência.

## Arquitetura espacial e design

- Desktop 1440 × 900: navegação lateral compacta (~72 px), conteúdo até 1280 px, grade de 12 colunas/16 px de gap. Dobra 1: caixa maior à esquerda, fluxo e poupança à direita, reserva e patrimônio na segunda linha. Essas são prioridades de conteúdo, não alturas forçadas.
- Dobra 2: linha diária de caixa realizado vs. projeção, referência zero e ritmo vs. orçamento; oferecer descrição/valores acessíveis. Dobra 3: até três vencimentos dos próximos sete dias e atalhos para registrar, importar e conferir.
- Celular: caixa → alerta crítico se houver → fluxo → demais; sem carrossel. Valores tabulares, hierarquia visual sem animação obrigatória; sem pizza ou tabela extensa. Superfícies neutras, cor de ação discreta; desvios com cor, ícone e texto.
- Abrir detalhes por controle explícito operável no toque e teclado, além de hover opcional. Mostrar fontes, período, inclusões e exclusões. Restaurar foco ao fechar. Validar contraste [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/).
- Construir um modelo tipado único da Home com valores em centavos, data civil do usuário, versão da fórmula, proveniência e estado por KPI. Distinguir carregando, sem dados, parcial e desatualizado. Componentes exibem valores, não recalculam. A IA não cria números. Privacidade remove montantes e séries também do DOM e da árvore de acessibilidade.

## Checklist de execução e saída

Tela Hoje publicada em 23/12/2026 (#1112, #1120 e #1121). Só o teste com pessoas continua aberto.

- [x] **P14.1 — Contrato de dados:** identificar fonte canônica e lacunas no Supabase de produção e nos testes Firebase; montar fixtures sintéticas e reconciliar valores por conta, data e natureza contábil.
- [x] **P14.2 — Protótipo:** primeira dobra desktop e celular. Score, metas, IA e recomendações ficam em detalhe. Validar estados vazio, negativo, desatualizado e privado.
- **P14.3 — Compreensão (na lista de [Pendências](../PENDENCIAS.md)):** em teste de cinco segundos, ocultar a tela e perguntar caixa disponível, se fecha positivo e se exige ação antes do fechamento. Meta de projeto: pelo menos 80% acertam as três; registrar tamanho da amostra e resultados desktop e celular. Não declarar a meta atingida sem medição.
- [x] **P14.4 — Implementação:** só após contrato e protótipo validados. Cobrir cartão/fatura e estorno, transferência interna, aporte e resgate, renda zero, virada/fuso, saldo negativo temporário, patrimônio cruzando zero, eventos sem cobertura e mascaramento real.
- [x] **P14.5 — Homologação:** validar sem perda de funcionalidades, teclado/touch, tema claro/escuro, layout móvel, 1440 × 900 e orçamento de bundle. E2E e CI no HEAD, Segurança e preview aprovados; depois verificar o SHA que chegou ao domínio oficial.

**Limites:** sem dados reais nos testes, serviços pagos ou migrations em produção. Não acoplar PRs de MFA a este trabalho. Escopo desta fase é a Home, não reescrever extrato, regras de acesso ou motores que já passaram em homologação.
