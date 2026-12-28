# Aceite da Inteligência Tributária em 28/12/2026

Base de conferência: `03cd084`. A matriz detalhada dos 33 requisitos definidos entre IT-001 e IT-054 e dos 15 cenários está no [Plano Diretor](https://chatgpt.com/space/page_39d227bf560c8191841d6980555223bf). A rastreabilidade do TX01 está em [PENDENCIAS.md](../PENDENCIAS.md), o escopo fiscal em [RULE-REGISTRY.md](RULE-REGISTRY.md) e os casos de referência em [TEST-VECTORS.md](TEST-VECTORS.md).

| Escopo | Evidência disponível | Aceite restante |
| --- | --- | --- |
| IT-001 a IT-005 | Inventário e matriz do [#1103](https://github.com/welitonsp/quantum-finance/pull/1103), vetores versionados e indicadores sintéticos. | Conferir o fluxo publicado e manter a origem de cada referência. |
| IT-010 a IT-015 · HT09, HT10 e HT14 | Conciliação, OCR e importação integrados. Fluxo sintético executado em [Supabase descartável](https://github.com/welitonsp/quantum-finance/pull/1228). | Conta de teste exclusiva em produção para importar, persistir, reconciliar, simular, exportar e conferir. |
| IT-020 a IT-022 e IT-054 · HT01 a HT05 e HT08 | Pacotes versionados, vetores de limite e triagem parcial de altas rendas. [#1244](https://github.com/welitonsp/quantum-finance/pull/1244) fixa vetores com alíquotas fornecidas como premissa. | Revisão fiscal independente de arredondamento, SPSM, previdência patrocinada, créditos e redutor. Regimes adicionais exigem fonte oficial e vetores. |
| IT-023 a IT-025 e IT-045 · HT11 | Cenários sintéticos, separação entre realizado e previsto, exportação e backtest com cortes temporais. | Precisão com amostra de referência independente e execução do fluxo publicado. |
| IT-014 e IT-030 a IT-034 · HT06 e HT07 | Planejamento e conferência familiar integrados. Este lote impede confirmação de despesa com conciliação bloqueada e inclui reembolso integral sem valor enviado à simulação. | Revisão independente do enquadramento, conferência de beneficiário e homologação autenticada. |
| IT-040 a IT-044 · HT12 | Monitor existente, publicação revisada, painel de leituras e ensaio de falha/divergência com respostas sintéticas. | Coleta oficial, revisão do arquivo de leituras e reprodução após troca efetiva de versão em ambiente autorizado. |
| IT-002 e IT-050 a IT-053 · HT13 a HT15 | RLS, MFA, exclusão e privacidade exercitados em ambiente descartável. Responsividade, teclado, temas e performance têm evidência em navegador. | Backup verificável com retenção, fluxo em produção com conta exclusiva e validação em aparelho físico. Gates do lote verificados no SHA final do PR. |
