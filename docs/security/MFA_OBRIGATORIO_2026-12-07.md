# MFA obrigatório — fechamento técnico de 2026-12-07

## Estado verificado

- O domínio `quantum-finance-pi.vercel.app` está compilado com
  `VITE_AUTH_PROVIDER=supabase`; Firebase está desligado nesse build.
- O projeto Supabase `quantum-finance` está `ACTIVE_HEALTHY`, em `sa-east-1`,
  PostgreSQL 17.
- As 28 tabelas `public` com RLS possuem política restritiva `*_mfa`.
- A definição hospedada de `public.mfa_ok()` ainda permite `aal1` quando a conta
  não possui fator verificado. Portanto, a interface exige enrollment, mas um
  cliente próprio ainda pode contornar essa etapa enquanto a nova migration não
  for aplicada.
- A migration `20261204000090_qf_h01_rpc_mfa.sql` também não consta no histórico
  hospedado. Nenhuma migration foi aplicada durante este trabalho.

## Correção preparada

`20261207071754_mfa_obrigatorio_aal2.sql` redefine `public.mfa_ok()` de forma
fail-closed: somente JWT com claim `aal2` acessa dados e RPCs protegidos. O fluxo
de enrollment continua possível porque usa a API de Auth, não as tabelas/RPCs do
schema `public`.

A função passa a `SECURITY INVOKER`, pois já não precisa consultar
`auth.mfa_factors`. Permissões explícitas permanecem: `authenticated` executa;
`anon` e `public` não.

O painel de configurações deixa de oferecer a remoção de fatores verificados.
A mudança deste PR é específica do Supabase, o provedor ativo.

## Evidências automatizadas

- SQL atualizado para provar que contas com e sem fator são recusadas em `aal1`
  e liberadas somente em `aal2`.
- E2E Supabase atualizado para testar o bloqueio da API antes do enrollment.
- A suíte SQL completa e o E2E com Supabase descartável são gates obrigatórios do
  Pull Request.

## Ordem segura de implantação

1. Mesclar somente após `CI`, `Security`, `Supabase SQL (RLS)` e
   `Supabase local (MFA)` aprovarem.
2. Confirmar que o frontend com enrollment obrigatório está publicado e estável.
3. Comparar a definição SQL hospedada com o repositório e reconciliar nomes e
   versões divergentes no inventário de migrations. Validar as dependências em
   ambiente isolado antes de selecionar as migrations para uma publicação
   autorizada. Os históricos têm versões diferentes e a ordem nominal do
   repositório não é prova de que uma migration esteja pendente.
4. Testar com conta sintética: `aal1` deve falhar com `42501/mfa_required`;
   enrollment + challenge deve produzir `aal2` e liberar leitura/RPC.
5. Executar os advisors de segurança novamente e registrar o resultado.

## Rollback

Se o enrollment hospedado falhar, não remover dados nem fatores. Restaurar
temporariamente a definição anterior de `public.mfa_ok()` que aceita `aal1` para
contas sem fator, corrigir o fluxo e repetir a implantação. O rollback reduz a
proteção e deve ter prazo curto, responsável e registro explícito.

## Restrição operacional

Este repositório contém a migration e os testes, mas a aplicação em produção
permanece uma etapa separada e deliberada. O trabalho de 2026-12-07 não executou
DDL no banco hospedado nem usou dados financeiros reais.
