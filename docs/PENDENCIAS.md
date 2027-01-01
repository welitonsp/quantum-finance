# Quantum Finance — Pendências

**Este é o único documento com o que falta.** Atualizado em 31/12/2026, conferido contra o código, os PRs até o #1288 e o banco de produção (só leitura). Item concluído sai daqui no mesmo PR e o registro vai para o [histórico](HISTORICO-PENDENCIAS.md). Os outros documentos do repositório explicam regras e critérios, mas não mantêm lista própria.

## 1. Com o dono

**A partir de janeiro de 2027**

- [ ] **SMS do cartão.** Começar a colar as compras em Cartões e enviar um texto real de compra parcelada e um de estorno. Até lá, o app mostra esses dois como não reconhecidos e não lança.
- [ ] **Imposto de Renda 2027.** Importar os informes do ano de 2026 quando forem publicados.

**Quando quiser**

- [ ] **Diversos.** Classificação manual, no ritmo do dono, em Movimentações > Revisar Diversos. Em 24/12 eram 23% dos lançamentos.
- [ ] **Conferência rápida no app**, com dados reais: exportar um CSV filtrado, levar um pagamento do extrato ao Imposto de Renda e baixar a cópia em Privacidade. A importação do extrato e das faturas já foi conferida.
- [ ] **iPhone.** Abrir as telas principais, o teclado nos formulários, a leitura do QR da nota e, se puder, Movimentações com o VoiceOver ligado ([roteiro](audit/M03_CHECKLIST_VERIFICACOES_REAIS.md)). O lembrete de contas já está feito.
- [ ] **Teste com cinco pessoas.** Cinco segundos na tela Hoje e três perguntas ([roteiro](product/P14.3-TESTE-CINCO-SEGUNDOS.md)). Meta: 80% de acerto por pergunta.
- [ ] **Backup, por último** (decisão de 23/12). A automação está pronta e nunca rodou: falta configurar os segredos e ligar `QF_BACKUP_ENABLED` ([roteiro](QUANTUM-BACKUP-RECOVERY.md)). Depois, provar uma restauração.

## 2. Próximas melhorias de código

Nada aqui impede o uso. A ordem é a sugerida.

- [ ] **Plano de segurança e controles (auditoria de 25/12):** o que fazer e como conferir está no [guia](audit/PLANO-DE-ACAO-SEGURANCA.md). Não publicar detalhes dos achados aqui.
  - [ ] **Com o dono:** PS01 Continuidade (é o item Backup acima), conferir o mês em cada conta quando a tela Hoje avisar (PS07), marcar os testes do banco, do login e a análise de código como obrigatórios na `main` e dizer quem fará a revisão separada (PS04) e fazer uma simulação curta de incidente (PS11).
  - [ ] **Comprovar com o tempo:** PS06 Monitoramento, com sete dias de execuções no ritmo combinado.
- [ ] **SMS do cartão, parcela e estorno:** reconhecer os dois formatos, depois que chegarem os textos reais.
- [ ] **Compras, segundo lote (auditoria de 31/12):**
  - [ ] Duas marcações ao mesmo tempo, no mesmo aparelho ou em dois, não podem apagar uma à outra (gravar só se a lista não mudou desde a leitura).
  - [ ] Criar a lista inteira numa gravação só: hoje uma falha no meio deixa a lista incompleta.
  - [ ] Gravar os preços da nota em lote, respeitando o limite de 240 por hora de `record_price_observation`.
- [ ] **Imposto de Renda (TX01)** — revisão parcial de 27/12/2026 sobre [9cb7cab](https://github.com/welitonsp/quantum-finance/commit/9cb7cabe31b6f402c94d815b8d311d0b2f06aee7). Critérios em [Quantum Tax Advisor](product/QUANTUM-TAX-ADVISOR.md) e [vetores](tax/TEST-VECTORS.md). Manter aberto até reunir as evidências abaixo.
  - **IT-001–005 e IT-010–015** — conferir com conta de teste e dados sintéticos a persistência da ficha, a conciliação do informe e a confirmação em lote de pagamentos, incluindo reembolsos e duplicidades. Reutilizar [#1091](https://github.com/welitonsp/quantum-finance/pull/1091) e [#1100](https://github.com/welitonsp/quantum-finance/pull/1100).
  - **IT-020–025** — confrontar TAX-004 com o programa do exercício 2027. Os [empates das reduções](https://github.com/welitonsp/quantum-finance/pull/1225) e as [3.000 bases do mínimo](https://github.com/welitonsp/quantum-finance/pull/1226) caracterizam o motor. Exigir revisão independente de créditos, excedente, redutor, SPSM e previdência patrocinada. Preservar a estimativa parcial. Verificar em separado as regras do ano-calendário 2027.
  - **IT-030–034** — conferir elegibilidade familiar e beneficiário, comparar cenários com dados incompletos e comprovar que hipóteses não viram lançamentos. Usar a [simulação de extras](https://github.com/welitonsp/quantum-finance/pull/1218) e a [memória exportada](https://github.com/welitonsp/quantum-finance/pull/1223).
  - **IT-040–045** — conferir a cobertura das fontes e os indicadores de completude, conciliação e precisão. Separar os [cortes sintéticos](https://github.com/welitonsp/quantum-finance/pull/1220) de fechamentos independentes e identificar amostra, data de corte e versão fiscal.
  - **IT-050–054** — anexar à homologação HT01–HT15 o SHA publicado, resultado por cenário, fluxo autenticado HT14 e aparelho físico HT15. [94 testes do motor](https://github.com/welitonsp/quantum-finance/actions/runs/52087244234/job/161057431729) e [133 E2E emulados](https://github.com/welitonsp/quantum-finance/actions/runs/52087244234/job/161060786350) passaram na main. Concluir o aceite antes de ampliar regimes.
- [ ] **Rotinas automáticas ainda sem prova:**
  - Monitor das fontes do Imposto de Renda: em 28/12 leu as páginas da Receita, mas as quatro leis do Planalto falharam. Com a correção de 31/12, a execução manual leu as sete fontes. Falta uma execução agendada verde (segundas, 08:00 de Brasília).
  - Lançamento automático de contas fixas: roda todo dia sem erro, mas nenhuma conta cadastrada está marcada para lançar sozinha (conferido em 31/12).

## 3. Depende de plano pago ou de decisão nova

- **Senhas vazadas no Supabase:** a proteção do painel exige plano pago. O app já faz a própria conferência.
- **Alertas de custo, metas de disponibilidade e rastreamento (F-15, L-05):** sem orçamento. O monitor do app cobre o básico; está marcado para cada hora, mas o GitHub tem rodado de 3 a 4 vezes por dia.
- **Busca automática na SEFAZ:** adiada pelo dono em 04/07/2026.
- **Open Finance:** exige certificado e orçamento.
- **Conversão automática de valores antigos para centavos:** bloqueada; não havia nenhum registro antigo.
- **Uso por outras pessoas:** antes, indicar o encarregado de dados e publicar política de privacidade e termos ([RIPD](RIPD.md)).

## Como usar esta lista

1. Antes de começar, atualize a `main` e veja os PRs abertos. Se já houver trabalho igual, continue nele.
2. Um assunto por PR, com dados fictícios e custo zero. Mudança no banco de produção exige autorização do dono para aquele caso.
3. Ao concluir, retire o item daqui e registre no [histórico](HISTORICO-PENDENCIAS.md) o PR, os testes e a conferência em produção.
4. As listas de [qualidade e publicação](CHECKLISTS.md) e os critérios de aceite dos documentos da IA são modelos para repetir a cada entrega, não pendências.
