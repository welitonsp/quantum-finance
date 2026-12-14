# Quantum Product Intelligence Engine — Fase QPI-01

## Objetivo e engenharia reversa
Aproveita conceitos do repositório do titular `welitonsp/sistema-gestao-compras` (`backend/services/product_normalization.py`, `product_matching.py`, `product_categorization.py`, `backend/core/classification_cache.py` e ADR de canonização). Implementação TypeScript original no Quantum, sem portar infraestrutura, bibliotecas Python ou dados.

## Entrega QPI-01
- Taxonomia de família/categoria com regras por palavras, tratamento de compostos e abstenção explícita.
- Normalização de abreviações e unidades; embalagem identificada só quando inequívoca; GTIN com dígito verificador; código interno somente no contexto do emitente.
- Identidade comercial separada da família semântica. A comparação retorna evidência/conflito e requer revisão; nunca une preços, altera nomes fiscais ou faz gravação por semelhança.
- Prévia na NFC-e e catálogo pesquisável do histórico existente, identificando variantes e itens pendentes. Contagens de observações, não totais de despesa.
- Sugestão externa de família/categoria em lote opcional (máximo 20), usando quantum-ai e seus gates existentes: JWT, consentimento, quota. Apenas IDs opacos e descrição sanitizada. Sem preço, CNPJ, GTIN, chave, endereço, documento ou logs brutos. Respostas validadas com taxonomia permitida, duplicidade e campos extras recusados. Sugestão em memória, nunca aplicação/gravação automática.
- Flags independentes `VITE_ENABLE_PRODUCT_AI=true` e `ENABLE_PRODUCT_AI=true` exigidas para ativação; padrão desligado. Não habilitar nem chamar provedor real sem homologação, consentimento e verificação de custo. Não mexer em secrets nem mudar plano.

## QPI-02 — memória persistente, ainda não entregue
Projetar catálogo pessoal, alias fiscal por emitente/código/descrição, revisão humana e reversão lógica (preservar observações e dados existentes). Isolamento por usuário, RLS/MFA, exportação/exclusão LGPD, idempotência e testes SQL isolados antes de aplicar migration; nenhum backfill destrutivo ou agrupamento de SKU somente por similaridade. Calcular equivalência de embalagem/unidade **separadamente** da identidade; não comparar preço bruto unitário de 1 kg e 5 kg como se fossem iguais. Categorização de gastos reais exige também reconciliar total/descontos e origem (observações de preço podem ser estimativas).

## Aceitação
- ARROZ TIPO 1 C e D da mesma família; 1 kg/5 kg, integral/parboilizado ou tipos distintos recusam equivalência de variante.
- Compostos (farinha de arroz, molho de tomate, leite condensado) tratados especificamente.
- Categoria desconhecida é revisão, sem SKU fictício.
- Nenhuma nota real, nenhum histórico alterado, nenhum dado sensível enviado a IA.
- Typecheck, lint, testes unitários/UI, segurança, cobertura, bundle, Playwright; backend e frontend opt-in não ativados na produção neste PR.

## Dependências
PR #919 (conciliação fiscal/clipboard) já foi homologado e integrado. QPI-01 não inclui migração nem fetch automático da SEFAZ.
