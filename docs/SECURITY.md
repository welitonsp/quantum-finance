# Segurança

Como o Quantum Finance protege os dados hoje (Supabase + Vercel). Atualizado em 25/12/2026. O código do Firebase que ainda está no repositório não faz parte do app publicado.

## Relatar um problema

Não abra issue nem PR com detalhes: o repositório é público. Fale com o dono em particular.

## Acesso

- Entrada por senha ou Google, sempre com o aplicativo autenticador. O banco confere as duas coisas em cada pedido.
- Só contas liberadas pelo dono usam a API.
- Cada aparelho pede o código do autenticador de novo depois de 30 dias. «Sair dos outros aparelhos», em Configurações, encerra as demais sessões. O servidor recusa um código com mais de 31 dias.
- O app fecha a sessão na tela depois de 30 minutos sem uso.

## Dados

- Cada linha pertence a uma conta, com regra de acesso por linha. Os testes `supabase/tests/rls_*.sql` tentam acessos indevidos a cada PR.
- Valores em centavos inteiros. O próprio banco grava o histórico das alterações.
- Quem acessa o quê está na [matriz de acessos](ACCESS_MATRIX.md), e onde cada dado fica, no [inventário](DATA_INVENTORY.md).

## Segredos

- Variáveis `VITE_*` são públicas. No app só podem estar o endereço do Supabase e a chave publicável.
- Chaves de IA ficam nos segredos da função `quantum-ai`. Segredos de automação ficam no GitHub.
- Nunca colocar segredo em código, log, issue ou conversa. Se vazar, trocar primeiro e investigar depois ([incidentes](INCIDENT_RESPONSE.md)).

## IA

- Só funciona com consentimento, sessão com autenticador e cota diária, conferidos no servidor.
- O aparelho reduz e filtra o texto antes do envio, e a função filtra de novo.
- A IA nunca grava: propõe, e a pessoa confirma.

## Importação

- Arquivos são lidos no aparelho, com limite de tamanho e de páginas.
- Uma chave por lançamento evita duplicar o que já entrou.

## Página

- `vercel.json` define os destinos de rede e os recursos permitidos. Destino novo precisa entrar ali e no teste `vercelSecurityHeaders.test.ts`.

## Verificações automáticas

| Verificação | Quando |
|---|---|
| Tipos, estilo, testes, build e bibliotecas | A cada PR |
| Acesso por linha, login e autenticador em banco local | A cada PR |
| Telas e fluxos no navegador | A cada PR |
| Procura de segredos e análise de código | A cada PR |
| App, login, banco e função da IA no ar | Várias vezes por dia |
| Se os monitores continuam rodando | Duas vezes por dia e a cada publicação |
