# QF-BR01 — Backup e restauração do banco (Supabase)

**Estado:** pronto no código; fica ativo quando o owner cadastrar os segredos (passo a passo abaixo).
Custo zero: GitHub Actions em repositório público e plano Free do Supabase.

## Como funciona

Todo dia às 03:17 (Brasília) o workflow [`backup-daily.yml`](../.github/workflows/backup-daily.yml):

1. Gera o dump lógico do banco de produção com o Supabase CLI: roles, esquema, dados (inclui `auth.users`) e histórico de migrations. A conexão usa o **session pooler** com TLS `verify-full` e a CA raiz do Supabase ([`supabase-root-ca.pem`](../scripts/backup/supabase-root-ca.pem)).
2. **Restaura** o dump num Supabase local descartável dentro do runner e confere linha por linha de cada tabela, as políticas RLS e as tabelas com RLS ([`restore-check.sh`](../scripts/backup/restore-check.sh)). Se a restauração falhar, nada é guardado e o workflow fica vermelho.
3. Cifra tudo com a **senha de recuperação** do owner (GPG simétrico, AES-256).
4. Envia só o `.tar.gz.gpg` e o `.sha256` para o **OneDrive** do owner, pasta `QuantumFinance/Backups`, relê o arquivo enviado e confere o SHA-256. Depois apaga dessa pasta as cópias `qf-*` com mais de 30 dias.

O texto claro existe apenas dentro do runner efêmero. Nada fica no GitHub além dos segredos do ambiente `backup`.

Falha do backup chega por e-mail do GitHub (falha de workflow agendado). Se o OneDrive recusar o acesso, o log diz `OneDrive recusou o acesso`: gere o token de novo (passo 2 abaixo) e atualize o segredo. O mesmo script também roda à mão com chave pública GPG e qualquer destino do rclone.

### O que o backup NÃO cobre

Refazer à mão numa recuperação de desastre (passo 5 da recuperação):

- Agendamentos do pg_cron (esquema `cron` fica fora do dump): `qf-recorrentes-diario`, criado pela migration `20261120000024`.
- Configuração do Auth (Site URL, login Google, MFA TOTP), segredos e código da função de borda `quantum-ai` (`GEMINI_API_KEY`), Vault e arquivos do Storage.
- Não é PITR: perde-se o que entrou depois do último backup (RPO de até 24 h).

## Ativar (owner, uma vez)

Todos os valores vão direto para o GitHub. Nunca cole senha ou token em chat.

1. **Senha de recuperação.** No iPhone: Ajustes → Senhas → **+** → *Criar senha forte* (ou o gerador do seu gerenciador de senhas), com pelo menos 20 caracteres. Salve com o nome "Backup Quantum". **Sem ela nenhum backup abre.**
2. **Acesso ao OneDrive** (precisa de um computador, uma vez). Baixe o rclone em [rclone.org/downloads](https://rclone.org/downloads/) e descompacte. No Windows, abra o PowerShell na pasta e rode `.\rclone.exe authorize "onedrive"`; no Mac, `./rclone authorize "onedrive"`. O navegador abre: entre na conta Microsoft do OneDrive e aceite. O terminal mostra um trecho que começa com `{"access_token"` e termina com `}`. Copie o trecho (pode copiar a saída inteira, o workflow separa). Serve para OneDrive pessoal ou de trabalho.
3. **URL do banco.** No Supabase (projeto `quantum-finance`) → *Connect* → **Session pooler** (porta 5432; a conexão direta é só IPv6 e o GitHub não alcança). Se não souber a senha do banco, gere uma nova em *Database → Settings → Reset database password* usando só letras e números (o app não usa essa senha). A URL fica assim: `postgresql://postgres.axvsknfbyfhrmkwvbbcn:SENHA@aws-...pooler.supabase.com:5432/postgres`.
4. **GitHub → Settings → Environments → New environment** `backup`. Em *Deployment branches and tags*, escolha *Selected branches* e adicione `main`. Nesse ambiente, crie três *Environment secrets*: `QF_BACKUP_PASSPHRASE` (passo 1), `QF_ONEDRIVE_TOKEN` (passo 2) e `QF_BACKUP_DB_URL` (passo 3).
5. **Settings → Secrets and variables → Actions → Variables → New repository variable** `QF_BACKUP_ENABLED` = `true`. Depois **Actions → Backup diário (Supabase) → Run workflow**. Em ~5 min o log mostra `OneDrive conectado`, `RESTORE_VERIFIED ...` e `BACKUP_TRANSFER_VERIFIED ...`, e o arquivo aparece no OneDrive.

Para desligar: apague a variável `QF_BACKUP_ENABLED`.

## Restaurar

### Ensaio (trimestral, sem tocar produção)

1. Baixe do OneDrive (`QuantumFinance/Backups`) o par `qf-<data>-....tar.gz.gpg` e `.sha256`.
2. Confira e decifre (Linux/WSL ou Mac com gpg; pede a senha de recuperação):
   ```bash
   sha256sum -c qf-*.sha256
   mkdir -m 700 restaurado && gpg --decrypt qf-*.tar.gz.gpg | tar -xzf - -C restaurado
   cd restaurado && sha256sum -c SHA256SUMS && cat restore-check.txt
   ```
   (No Windows, o Kleopatra do [Gpg4win](https://www.gpg4win.org/) decifra o `.gpg` pedindo a senha; o `.tar.gz` abre com o 7-Zip.)
3. Suba um Supabase local vazio (`supabase init && supabase start`, Docker ligado) e rode
   `bash scripts/backup/restore-check.sh restaurado postgresql://postgres:postgres@127.0.0.1:54322/postgres`.
   Resultado esperado: `RESTORE_VERIFIED`. Apague a pasta `restaurado` ao terminar.

### Desastre (banco perdido ou corrompido)

1. Pare as gravações: sem migrations nem merges até terminar.
2. Crie um projeto Supabase **novo** e vazio (mesma região, `sa-east-1`). Nunca restaure por cima de um banco com dados.
3. Decifre o backup mais recente como no ensaio.
4. Restaure numa única transação pelo session pooler do projeto novo (guia oficial do Supabase):
   ```bash
   psql "$NOVA_URL_SESSION_POOLER" -v ON_ERROR_STOP=1 --single-transaction \
     -f roles.sql -f schema.sql -f history_schema.sql \
     -c 'SET session_replication_role = replica' \
     -f data.sql -f migration_history.sql
   ```
5. Refaça o que o backup não cobre: rode de novo o `cron.schedule` da migration `20261120000024`; publique a função `quantum-ai` e cadastre `GEMINI_API_KEY`; Site URL, Google e MFA no Auth.
6. Troque URL e chave publishable no `.env.production` (PR) e atualize o segredo `QF_BACKUP_DB_URL`.
7. Confira no app: login com MFA, totais de Hoje e Movimentações, categorias e Remuneração.

## Testes

- PR que toca `scripts/backup/**`: [`backup-synthetic.yml`](../.github/workflows/backup-synthetic.yml) roda o teste sem banco (`test-backup.sh`) e um ensaio real com dois Supabase locais (origem com as migrations do repo e dados fictícios → backup cifrado → restauração idêntica).
- Ensaio local de 17/12/2026: `RESTORE_VERIFIED tables=72 rows=516 policies=112 rls_tables=35`; origem e alvo iguais em lançamentos, soma de `value_cents`, histórico, usuários, políticas, funções, triggers e migrations.

## Fontes

- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- https://supabase.com/docs/guides/deployment/ci/backups
- https://supabase.com/docs/guides/database/connecting-to-postgres
