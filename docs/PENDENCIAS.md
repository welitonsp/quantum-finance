# Quantum Finance — Pendências

**Este é o único documento com o que falta.** Atualizado em 23/12/2026. Item concluído sai daqui no mesmo PR e o registro vai para o [histórico](HISTORICO-PENDENCIAS.md). Os outros documentos do repositório explicam regras e critérios, mas não mantêm lista própria.

## 1. Com o dono

- [ ] **Categorias em Diversos.** Em Configurações, conferir as sugestões e tocar em "Criar as regras escolhidas". Escolher a categoria sem tocar no botão não salva.
- [ ] **Conferência rápida no app**, com dados reais: importar um OFX e reimportar o mesmo arquivo; exportar um CSV filtrado; pagar uma fatura e ver Contas, Cartões e Hoje; levar um pagamento do extrato ao Imposto de Renda; baixar a cópia em Privacidade.
- [ ] **Lembrete no iPhone.** Adicionar o app à Tela de Início pelo Safari, entrar, abrir Contas a pagar, ligar o lembrete e tocar em "Enviar um teste".
- [ ] **iPhone físico.** Abrir as telas principais, o teclado nos formulários e a leitura do QR da nota ([roteiro](audit/M03_CHECKLIST_VERIFICACOES_REAIS.md)).
- [ ] **Teste com cinco pessoas.** Cinco segundos na tela Hoje e três perguntas ([roteiro](product/P14.3-TESTE-CINCO-SEGUNDOS.md)). Meta: 80% de acerto por pergunta.
- [ ] **Backup, por último** (decisão de 23/12). A automação está pronta e nunca rodou: falta configurar os segredos e ligar `QF_BACKUP_ENABLED` ([roteiro](QUANTUM-BACKUP-RECOVERY.md)). Depois, provar uma restauração.

## 2. Próximas melhorias de código

Nada aqui impede o uso. A ordem é a sugerida.

- [ ] **Imposto de Renda (TX01):** imposto mínimo de altas rendas, regras de 2025 e de 2027, arredondamento oficial (TAX-004), vários pagadores e conciliação com comprovantes. Critérios em [Quantum Tax Advisor](product/QUANTUM-TAX-ADVISOR.md).
- [ ] **Cópia de dados (EX02):** incluir as despesas de grupo do próprio titular e o contador de uso da IA.
- [ ] **Recorrentes:** acompanhar a primeira execução real do agendador, que só acontece quando houver uma despesa fixa cadastrada, e recuperar a "Ação de 1 Toque" depois de recarregar a página.
- [ ] **Acessibilidade de Movimentações:** percurso completo com leitor de tela ([#987](https://github.com/welitonsp/quantum-finance/issues/987)).
- [ ] **Contas a pagar, complemento:** incluir as parcelas de Dívidas na lista e no lembrete (hoje entram contas cadastradas e faturas de cartão).
- [ ] **Orçamento:** levar a sobra de um mês para o seguinte.
- [ ] **Investimentos:** rentabilidade por período.
- [ ] **Restaurar a cópia de dados pela tela** (hoje a cópia só é baixada).
- [ ] **Notas fiscais (NF01):** registro fiscal por item, com reimportação, desconto e tributos.
- [ ] **Selo de Integridade** (rastrear cada número até a fonte) e **Copiloto que Cumpre** (compromissos verificáveis no Diário de Decisões).
- [ ] **Privacidade:** esconder valores dentro das telas, sem precisar fechar a tela inteira (H0.1c).
- [ ] **Manutenção:** dividir os componentes maiores, medir a cobertura de testes em todo o `src/` ([mapa](audit/QA01-LACUNAS-2026-12-15.md)) e remover o código do Firebase que saiu de produção.

## 3. Depende de plano pago ou de decisão nova

- **Senhas vazadas no Supabase:** a proteção do painel exige plano pago. O app já faz a própria conferência.
- **Alertas de custo, metas de disponibilidade e rastreamento (F-15, L-05):** sem orçamento. O monitor de hora em hora cobre o básico.
- **Busca automática na SEFAZ:** adiada pelo dono em 04/07/2026.
- **Open Finance:** exige certificado e orçamento.
- **Conversão automática de valores antigos para centavos:** bloqueada; não havia nenhum registro antigo.
- **Uso por outras pessoas:** antes, indicar o encarregado de dados e publicar política de privacidade e termos ([RIPD](RIPD.md)).

## Como usar esta lista

1. Antes de começar, atualize a `main` e veja os PRs abertos. Se já houver trabalho igual, continue nele.
2. Um assunto por PR, com dados fictícios e custo zero. Mudança no banco de produção exige autorização do dono para aquele caso.
3. Ao concluir, retire o item daqui e registre no [histórico](HISTORICO-PENDENCIAS.md) o PR, os testes e a conferência em produção.
4. As listas de [qualidade e publicação](CHECKLISTS.md) e os critérios de aceite dos documentos da IA são modelos para repetir a cada entrega, não pendências.
