# Incidente: Imposto de Renda implementado na Calculadora AC4 (12/2026)

**Situação em 17/12/2026:** corrigido na Calculadora AC4 (v104 publicada) e conferido contra o motor do Quantum. Relatório do outro lado: [`docs/INCIDENTE-IR-V103.md` na Calculadora AC4](https://github.com/calculadora-ac4-pmgo/calculadora-ac4-pmgo.github.io/blob/main/docs/INCIDENTE-IR-V103.md).

## Resumo

Em 13/12/2026 um módulo de IR (IRRF mensal, 13º, ajuste anual e leitura do PDF do RHNet) foi feito na Calculadora AC4 ([#118](https://github.com/calculadora-ac4-pmgo/calculadora-ac4-pmgo.github.io/pull/118), `a1a0c18`, publicado como v103 em 17/12). O lugar certo é este repositório, que já tinha o Módulo IR e recebeu o motor 2026 nos #1003–#1007. A v104 da calculadora ([#120](https://github.com/calculadora-ac4-pmgo/calculadora-ac4-pmgo.github.io/pull/120), `afeeceb`) retirou o módulo, preservou os dados locais (`pmgoIR` passa a sair no backup) e criou uma guarda de escopo.

**Nada foi copiado da calculadora para cá.** O código de lá era duplicado e tinha erros. Os erros viraram uma lista de conferência do motor do Quantum (abaixo).

## Causa raiz

1. O destino não foi confirmado: o pedido veio durante um trabalho na calculadora e "dentro" foi lido como "dentro deste app".
2. O Quantum não foi consultado antes de implementar.
3. Nenhum dos dois `CLAUDE.md` dizia a finalidade de cada produto. Agora os dois dizem.

## Conferência do Quantum contra os erros da calculadora

| ID | Erro na calculadora (v103) | Situação no Quantum |
| --- | --- | --- |
| IR-001 | Tributável reconstruído como Base IRRF + previdência + pensão + dependentes | **Não se aplica.** `fromPayrollSummary.ts` usa a ficha anual com a classificação feita pela pessoa; rubrica sem classificação fica fora da base e aparece em `missingData`. |
| IR-002 | Parcela isenta de 65 anos sem separar a renda elegível; no ajuste, somava o 13º | **Corrigido no [#1012](https://github.com/welitonsp/quantum-finance/pull/1012).** A regra estava bloqueada (UNDER_REVIEW) por falta do dispositivo. Agora usa a Lei 7.713/1988, art. 6º, XV, i, só sobre proventos de aposentadoria, pensão, reserva ou reforma, e no ajuste conta meses × R$ 1.903,98, sem o 13º. **Pendente:** campo na tela do ajuste anual e a parcela do 13º. |
| IR-003 | Instrução dividida em partes iguais entre pessoas | **Não se aplica.** `educationByPersonCents` aplica o teto por pessoa. |
| IR-004 | Isenção por palavra-chave ("AUX.", "INDENIZ") sem revisão | **Parcial.** A sugestão pelo nome só roda num clique ("Sugerir tipos pelo nome") e marca a linha como sugerida; o padrão é "a revisar". Falta citar o fundamento legal de cada tipo sugerido. |
| IR-005 | Mês guardado sobrescrevia o anterior | **Não se aplica.** `payroll_monthly_records` é único por fonte + competência + revisão e por hash do arquivo. |
| IR-006 | PDF lido sem limites, na thread principal | **Parcial.** `readRhnetPayslip.ts` limita 2 MB, 12 páginas e 20 mil células, confere `%PDF-` e usa o worker do pdf.js com `stopAtErrors`. **Falta** um tempo máximo de leitura. |
| IR-007 | Moléstia grave zerava toda a renda | **Não se aplica.** Não há chave global; cada provento é classificado como tributável ou isento. **Falta** um fluxo guiado que só ofereça a isenção a proventos de aposentadoria, reforma ou pensão. |
| IR-008 | Dados do IR fora do backup | **Não se aplica** (conferido em 17/12). A folha salva entra na cópia e na exclusão de dados (#960, RPC `payroll_copy_manifest`), inclusive a categoria de cada desconto. As escolhas de classificação da ficha anual **não são gravadas em lugar nenhum**: vivem só na memória da tela e somem ao recarregar, então não há o que copiar. Se um dia forem guardadas, têm de entrar no manifesto da cópia. |

Outra diferença encontrada: a calculadora montava a tabela anual multiplicando a mensal por 12, o que dá parcelas a deduzir até R$ 0,10 diferentes das oficiais. O Quantum usa os valores publicados pela Receita (`rules2026.ts`).

## Pendências abertas por este incidente

- [x] IR-002b · Campo "proventos de reserva, reforma, aposentadoria ou pensão (65 anos ou mais)" e meses de direito na tela do ajuste anual; parcela isenta do 13º com fundamento. [#1016](https://github.com/welitonsp/quantum-finance/pull/1016): parcela do 13º até R$ 1.903,98, informativa (RIR/2018, art. 700, IV, c/c art. 711).
- [x] IR-004b · Fundamento legal (ou "a revisar") ao lado de cada tipo sugerido na ficha anual. [#1017](https://github.com/welitonsp/quantum-finance/pull/1017).
- [x] IR-006b · Tempo máximo na leitura do PDF do RHNet, com mensagem clara. [#1018](https://github.com/welitonsp/quantum-finance/pull/1018): 20 s.
- [x] IR-007b · Isenção por moléstia grave guiada e restrita a proventos de aposentadoria, reforma ou pensão (Lei 7.713/1988, art. 6º, XIV). [#1019](https://github.com/welitonsp/quantum-finance/pull/1019): ativa recusada, laudo oficial (Lei 9.250/1995, art. 30), pensão pelo inciso XXI, marcação um a um.
- [x] IR-008b · Conferir se as classificações da ficha anual entram na cópia de dados; se não, incluir. Conferido: não são gravadas (ver IR-008 acima). Nada a incluir. As preferências do R9 (conta e dia do pagamento por fonte, sem valores) ficam só no aparelho.

## Dados pessoais

O PDF de teste que a calculadora publicou tinha nome, CPF e documentos trocados, mas valores reais. Ele saiu da árvore da calculadora e continua no histórico dela (não reescrito por regra). Nenhum arquivo dele entrou aqui. Os testes deste repositório seguem só com valores fictícios.
