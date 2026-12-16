# P14 — Quantum Hoje V3: referência visual consolidada

**Status:** direção visual autorizada para desenvolvimento; protótipo isolado, sem homologação funcional ou ativação produtiva.  
**Base conferida:** main `1d514d5fc9b3385e9038de6efebd411b92a83655`, 16/12/2026.  
**Referências:** [P14](P14-HOME-HOJE.md), [contrato de dados](P14.1-CONTRATO-DADOS-HOME.md), [protocolo de compreensão](P14.3-TESTE-CINCO-SEGUNDOS.md), [protótipo V3](prototypes/p14-hoje-v3.html).

## Decisão de produto

A Home responde a três perguntas: como está meu dinheiro, o que precisa de minha atenção e o que acontece nos próximos dias. A complexidade financeira fica nos motores e nos módulos especialistas. Esta referência consolida a direção visual revisada; não altera o estado das entregas P14 existentes. Reconciliar os requisitos abaixo com o checklist vivo, sem criar um segundo backlog concorrente.

## Interface

- Desktop: Agora em destaque à esquerda, até três decisões prioritárias à direita, agenda abaixo. Manter navegação, tokens e temas existentes.
- Mobile: alerta crítico (se houver), Agora, decisões, agenda, detalhes; sem carrossel e sem rolagem horizontal.
- Agora: um número principal, o menor saldo diário após obrigações conhecidas antes da próxima renda confirmada, com rótulo explícito de data e exclusão dos gastos variáveis não modelados. Saldo liquidado atual em posição secundária. Se houver déficit, apresentar data, magnitude e causa. Sem cobertura, apresentar apenas valores confirmados, motivo e ação corretiva.
- Não denominar esse número "posso gastar", nem garantir ausência de insuficiência intradiária. Uma faixa preditiva de gastos essenciais/variáveis só aparece no detalhe se houver validação retrospectiva, cobertura e definição de incerteza. Nunca converter falta de dados em zero.
- Precisa de você: até três sinais, deduplicados e priorizados por risco de caixa, urgência, prazo, impacto, confiabilidade e ação. Não criar anúncios genéricos de IA. A ação encaminha ao módulo responsável; qualquer mutação requer os controles de confirmação já existentes.
- Próximos dias: até cinco eventos canônicos, com datas civis, valores e estados. A agenda completa fica acessível.
- Ver meu mês e Ver análises: preservar acesso ao fluxo realizado, aportes líquidos, taxa de poupança, reserva, patrimônio, score, gráficos, Gêmeo e briefing. Não eliminar funcionalidade sem destino definido.
- Privacidade: remover valores de apresentação e acessibilidade, atributos, tooltips, gráficos, títulos e payloads da IA. O protótipo mascara os valores visíveis fictícios; não é prova de isolamento de dados reais.
- Um botão principal de registro aproveita a ação existente no shell da aplicação; não duplicar atalhos na primeira dobra. O HTML é independente do shell e não implementa navegação ou registro reais.
- Usar design system atual em produção, sem hardcode de paleta desnecessário. O verde profundo e os fundos neutros do HTML são referência, não novos tokens obrigatórios. Tipografia tabular, contraste adequado, movimento reduzido, sem CountUp de dois segundos nos saldos.
- O protótipo não é a implementação: contém cenários sintéticos normal, crítico, parcial e offline, privacidade independente, temas claro/escuro e largura simulada mobile. Não usa API, dados do usuário ou dependências.

## Contratos e integração

Reaproveitar homeKpis.ts, cashPositionAdapter.ts, invoiceCashEvidence.ts e motores homologados. Fontes canônicas independentes da paginação e pesquisa de Movimentações; validar semântica dos agregados antes de usar. Em centavos inteiros, datas civis explícitas, identificadores canônicos, cobertura e origem por indicador. O menor saldo deve considerar a posição inicial e os eventos anteriores ao próximo recebimento confirmado; eventos no mesmo dia sem ordem comprovada não sustentam garantia intradiária. Renda estimada não entra no cálculo principal; conciliar folha, recorrência e crédito bancário. Sem renda confirmada, explicitar horizonte alternativo até fim do mês, incluindo o caso em que hoje já é o último dia.

HomeViewModel único, adaptadores por domínio, motores puros e renderização sem recálculo. A IA explica resultados já calculados e respeita a política de privacidade. Não executar mutações a partir de texto gerado.

| Domínio | Contrato de integração |
|---|---|
| Contas / Movimentações | Saldo liquidado, fluxo realizado, cobertura e data; sem duplicar transferências. |
| Cartões / Recorrências | Obrigações líquidas por identificador, faturas e ocorrências já liquidadas excluídas da previsão. |
| Remuneração | Renda líquida recebida, confirmada ou estimada; descontos já realizados na folha não são novas saídas. |
| Dívidas | Parcelas a vencer distintas do principal patrimonial; sem dupla contagem. |
| Investimentos / Patrimônio | Liquidez comprovada, resgates e aportes, vencimentos, reservas segregadas; sem tratar ativos ilíquidos como caixa. |
| Compras / Planejamento | Sinais com evidência e ação; economia estimada não é entrada contábil. |
| Gêmeo Financeiro | Cenários com bases e semântica reconciliadas; não apresentar projeções concorrentes como equivalentes. |
| IRPF | Somente sinais homologados do Tax Advisor; prazo, fonte legal, vigência, elegibilidade, estimativa se disponível. Obrigações legais sem valor quantificável continuam elegíveis para alerta; risco de caixa mantém prioridade. Oportunidades fiscais não são receitas previstas. |

## Execução e gates

Mapear H0.1–H2.6 da proposta revisada às tarefas P14/UI01 existentes.
1. **P0 confiança:** reproduzir e corrigir privacidade; independência da paginação e filtros; adaptador de próxima renda; integrar P14 com horizonte parametrizado, menor saldo e primeira data negativa.
2. **P1 experiência:** ViewModel único, ranking determinístico, blocos Agora/Precisa de você/Próximos dias, acesso ao detalhe, estados loading/parcial/stale/indisponível/offline/sem base/pronto.
3. **P2 homologação:** teste humano em cinco segundos, acessibilidade, responsividade, desempenho, E2E, segurança, confirmação do SHA produtivo e validação autenticada. Ativação progressiva com reversão; não ativar a nova Home antes dos gates.

Critérios: testes sintéticos com oráculo independente em centavos; déficit intermediário, fatura parcial e estorno, empréstimo, transferência, aporte/resgate, renda zero, data civil/virada de mês, renda confirmada/estimada/recebida, contas sem cobertura e privacidade. Com 1.001 lançamentos e filtro ativo, indicadores confirmados devem permanecer idênticos. Testar 320/390/768/1024/1440 px, claro/escuro, teclado, leitor de tela, zoom 200%, WCAG 2.2 AA. Meta humana de pelo menos 80% de acerto por pergunta em cinco segundos, separadamente desktop e mobile; prioridade identificada em 15 segundos, início da ação em até três interações. Medir LCP ≤2,5s, INP ≤200ms, CLS ≤0,1 no p75 de campo quando disponível; evidência de laboratório não substitui campo. Não atribuir 10/10 sem prova.

**Governança:** CI e revisão no HEAD, custo adicional zero, sem dados reais, sem flexibilizar gates, sem alterações destrutivas ou migrations produtivas não autorizadas. PRs pequenos e independentes. Coordenar com Claude; o PR #1007 de IRPF estava aberto na consulta, não interfere neste protótipo. Confirmar situação atual antes de integrar. Este documento não altera autorização de produção nem declara tarefa concluída.
