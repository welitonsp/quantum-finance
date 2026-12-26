# Inventário de dados

Onde ficam os dados da pessoa no Quantum Finance (Supabase). Atualizado em 25/12/2026. Não escreva dados reais aqui. As colunas de cada tabela estão em [`supabase/migrations`](../supabase/migrations).

Todas as tabelas com dados da pessoa têm a conta dona da linha e regra de acesso por linha: só ela lê, com o autenticador confirmado.

## Banco

| Assunto | Tabelas | Sensibilidade | Vai na cópia dos dados |
|---|---|---|---|
| Lançamentos | `transactions`, `transaction_history`, `transaction_purges` | Alta | Sim |
| Contas e saldos | `accounts`, `account_history`, `account_reconciliations` | Alta | Sim |
| Cartões | `credit_cards` | Alta | Sim |
| Planejamento | `budgets`, `goals`, `recurring_tasks`, `recurring_execution_links`, `planning_history`, `score_history`, `challenges` | Alta | Sim |
| Dívidas e bens | `debts`, `debt_payments`, `assets` | Alta | Sim |
| Folha de pagamento | `payroll_sources`, `payroll_monthly_records`, `payroll_rubric_entries` | Alta | Sim |
| Imposto de Renda | `ir_dependent_counts` | Alta | Sim |
| Compras | `shopping_lists`, `price_observations`, `nfce_tributos`, `shopping_product_alias_events` | Média | Sim |
| Categorias | `categories`, `category_rules` | Média | Sim |
| IA | `ai_decisions` | Média | Sim |
| Privacidade | `user_consents`, `data_processing_log` | Média | Sim |
| Lembrete no celular | `push_tokens` | Média | Sim, sem o endereço do aparelho |
| Grupos | `groups`, `group_members`, `group_invites`, `group_expenses`, `group_expense_shares` | Média | Não |
| Controle interno | `ai_usage`, `app_allowed_users`, `push_outbox`, `push_server`, `payroll_write_control`, `payroll_portability_versions` | Baixa a média | Não |

A lista exata da cópia está em `EXPORTABLE_TABLES` (`dataPrivacySupabase.ts`), com a folha tratada à parte.

## Fora do banco

| Onde | O que guarda | Quando sai |
|---|---|---|
| Armazenamento, pasta `comprovantes` | Fotos e PDFs anexados a lançamentos | Ao excluir a conta. Não vão na cópia: a tela avisa para salvar antes |
| Autenticação do Supabase | E-mail, sessões e autenticador | Ao excluir a conta |
| Aparelho | Preferências, fila sem internet e arquivos do app | Ao limpar os dados do site |
| Provedor de IA | Texto já filtrado das perguntas e descrições, só com consentimento | Conforme o termo do provedor ([RIPD](RIPD.md)) |
| Registros do Supabase, Vercel e GitHub | Horário, rota e resultado, sem valores | Conforme o prazo de cada serviço |

## Regras

- Excluir um lançamento o tira das telas e mantém o histórico. A exclusão por período apaga de vez e registra só a contagem.
- Excluir a conta apaga tudo o que é só da pessoa. Nos grupos, despesas quitadas ficam para os outros, sem o nome.
- Tabela nova entra aqui, na cópia dos dados e nos testes de acesso no mesmo PR.
