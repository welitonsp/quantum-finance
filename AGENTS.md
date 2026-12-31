# Instruções para agentes de IA (ChatGPT/Codex, Claude e outros)

As regras do projeto estão em [CLAUDE.md](CLAUDE.md) e valem para qualquer IA. Leia antes de alterar o código. O que falta fazer está em [docs/PENDENCIAS.md](docs/PENDENCIAS.md).

## Nota de versão: obrigatória em todo PR que muda o app

O dono usa mais de uma IA neste repositório e acompanha pelo número da versão o que está no ar. Cada PR que altera `src/`, `public/`, `index.html`, `supabase/migrations/` ou `supabase/functions/` traz **um** arquivo novo em `src/features/version/notes/`. Só testes, documentação ou CI não precisam.

1. Atualize a branch com a `main` e veja o maior número da pasta.
2. O nome do arquivo é o número seguinte: novidade ou melhoria sobe o do meio (`1.14.0` → `1.15.0`); correção sobe o último (`1.14.0` → `1.14.1`). O primeiro só muda quando o dono pedir.
3. Conteúdo:

```json
{
  "date": "2026-12-31",
  "by": ["ChatGPT"],
  "title": "Título curto, em português",
  "changes": ["O que mudou para quem usa o app, em uma frase, sem termo técnico."]
}
```

`by` é quem fez: `Claude`, `ChatGPT` ou os dois. Não coloque valores, nomes de pessoas nem dados reais: o repositório é público.

Se outro PR entrar antes e usar o mesmo número, atualize a branch e renomeie o **seu** arquivo para o número seguinte. Notas já publicadas não mudam de número.

O CI confere com `node scripts/check-release-note.mjs origin/main` e, se faltar a nota, diz qual número usar. Não há número de versão para mudar em outro lugar: o app lê o da nota mais nova, e `/version.json` no site mostra o que está publicado.
