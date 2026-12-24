# Quantum Finance — Pendências

**Este é o único documento com o que falta.** Atualizado em 24/12/2026, conferido contra o código, os PRs até o #1161 e o banco de produção (só leitura). Item concluído sai daqui no mesmo PR e o registro vai para o [histórico](HISTORICO-PENDENCIAS.md). Os outros documentos do repositório explicam regras e critérios, mas não mantêm lista própria.

## 1. Com o dono

**Decisões**

- [ ] **Bens em Patrimônio.** Um financiamento entra como dívida, mas o app não registra o valor do bem, e o patrimônio líquido fica menor do que é. Decidir se o app passa a registrar bens.
- [ ] **Chave do app Atalhos.** Decidir se o painel da chave sai de Configurações (#1157), já que a escolha foi colar o texto do SMS em Cartões (#1158).
- [ ] **Vídeo institucional.** Dar a opinião sobre a versão de 10 segundos.

**A partir de janeiro de 2027**

- [ ] **SMS do cartão.** Começar a colar as compras em Cartões e enviar um texto real de compra parcelada e um de estorno. Até lá, o app mostra esses dois como não reconhecidos e não lança.
- [ ] **Imposto de Renda 2027.** Importar os informes do ano de 2026 quando forem publicados.

**Quando quiser**

- [ ] **Diversos.** Classificação manual, no ritmo do dono, em Movimentações > Revisar Diversos. Em 24/12 eram 23% dos lançamentos.
- [ ] **Conferência rápida no app**, com dados reais: exportar um CSV filtrado, levar um pagamento do extrato ao Imposto de Renda e baixar a cópia em Privacidade. A importação do extrato e das faturas já foi conferida.
- [ ] **iPhone.** Abrir as telas principais, o teclado nos formulários e a leitura do QR da nota ([roteiro](audit/M03_CHECKLIST_VERIFICACOES_REAIS.md)). O lembrete de contas já está feito.
- [ ] **Teste com cinco pessoas.** Cinco segundos na tela Hoje e três perguntas ([roteiro](product/P14.3-TESTE-CINCO-SEGUNDOS.md)). Meta: 80% de acerto por pergunta.
- [ ] **Backup, por último** (decisão de 23/12). A automação está pronta e nunca rodou: falta configurar os segredos e ligar `QF_BACKUP_ENABLED` ([roteiro](QUANTUM-BACKUP-RECOVERY.md)). Depois, provar uma restauração.

## 2. Próximas melhorias de código

Nada aqui impede o uso. A ordem é a sugerida.

- [ ] **Cópia de dados (EX02):** incluir o número de dependentes informado no Imposto de Renda (`ir_dependent_counts`), as despesas de grupo do próprio titular e o contador de uso da IA.
- [ ] **Desfazer parcela pela tela Dívidas:** hoje devolve o saldo da dívida, mas deixa o lançamento criado em Contas a pagar. Por Contas a pagar, desfazer já acerta os dois.
- [ ] **SMS do cartão, parcela e estorno:** reconhecer os dois formatos, depois que chegarem os textos reais.
- [ ] **Imposto de Renda (TX01):** imposto mínimo de altas rendas, regras de 2027 (sem tabela publicada na conferência de 23/12), arredondamento oficial (TAX-004) e conciliação com comprovantes de várias fontes. Critérios em [Quantum Tax Advisor](product/QUANTUM-TAX-ADVISOR.md).
- [ ] **Rotinas automáticas ainda sem prova:**
  - Monitor das fontes do Imposto de Renda: a única execução agendada, em 21/12, falhou. A correção foi publicada; a próxima é em 28/12.
  - Aviso de extrato atrasado: primeira execução em 25/12.
  - Lançamento automático de contas fixas: roda todo dia sem erro, mas não há conta fixa cadastrada para comprovar.
- [ ] **Ação de 1 Toque:** recuperar uma confirmação pendente depois de recarregar a página.
- [ ] **Acessibilidade de Movimentações:** percurso completo com leitor de tela ([#987](https://github.com/welitonsp/quantum-finance/issues/987)).
- [ ] **Restaurar a cópia de dados pela tela** (hoje a cópia só é baixada).
- [ ] **Notas fiscais (NF01):** registro fiscal por item, com reimportação, desconto e tributos.
- [ ] **Selo de Integridade** (rastrear cada número até a fonte) e **Copiloto que Cumpre** (compromissos verificáveis no Diário de Decisões).
- [ ] **Manutenção:** dividir os componentes maiores, medir a cobertura de testes em todo o `src/` ([mapa](audit/QA01-LACUNAS-2026-12-15.md)) e remover o código do Firebase que saiu de produção.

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
