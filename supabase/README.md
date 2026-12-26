# Supabase — banco do Quantum Finance

Migração do Firebase para Supabase + Vercel (plano: etapa 2 em diante).

- `migrations/` — SQL aplicado em ordem no projeto Supabase. Nunca editar uma
  migration já aplicada: criar outra nova.
- `tests/rls_*.sql` — testes de RLS e do histórico append-only. Rodam no CI
  (`.github/workflows/supabase-sql.yml`) num Postgres 16 puro.
- `tests/local_auth_stub.sql` — simula `auth.uid()` e as roles `anon` e
  `authenticated` do Supabase. **Só para teste**: nunca aplicar no projeto real.

## Conferir o que está na produção

O registro de migrations da produção não tem os mesmos números destes arquivos: o conector grava a data da aplicação, e o que o dono roda no SQL Editor não entra no registro. Compare pelo nome e, na dúvida, pelo objeto (tabela, coluna, função ou política). Nunca reaplique um arquivo só porque o número dele não aparece lá.

## Rodar localmente

```bash
psql -v ON_ERROR_STOP=1 -f supabase/tests/local_auth_stub.sql
for f in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -f "$f"; done
psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_core_financeiro.sql
```

## Contratos mantidos do Firebase

| Firebase | Supabase |
| --- | --- |
| `value_cents` inteiro | `bigint` em centavos, `check (value_cents > 0)` |
| Modelo A (`_lastOpId` + history no batch) | trigger grava `transaction_history` na mesma transação SQL |
| History append-only | sem INSERT/UPDATE/DELETE para o cliente |
| `importHash` fora de before/after | removido por `tx_history_snapshot` |
| `firestore.rules` | RLS `user_id = auth.uid()` + FKs compostas por usuário |
| Rollups mensais | views `monthly_totals` e `monthly_category_totals` |
| callable `createTransfer` | RPC `create_transfer` (atômica, idempotente); cliente não grava transferência direto |
| `accounts/{id}/history` | `account_history` append-only, inclusive para conta apagada |

## Lembrete de contas (função `lembrete-contas`)

Depois das migrations `20261223170000` e `20261223171000`, com autorização do dono:

1. Publicar `functions/lembrete-contas` (`index.ts` e `webPush.ts`) com `verify_jwt` desligado: quem chama é o banco, com a senha guardada em `push_server`.
2. Gravar o endereço: `update public.push_server set function_url = 'https://<ref>.supabase.co/functions/v1/lembrete-contas';`
3. Rodar `select public.push_deliver();` uma vez. A função gera as chaves de envio e `push_server.vapid_public_key` deixa de ser nula.

Sem o passo 2 nada é enviado. Não apagar `push_server`: chaves novas obrigam cada aparelho a ligar o lembrete de novo.
