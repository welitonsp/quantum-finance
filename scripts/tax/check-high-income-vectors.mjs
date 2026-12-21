/**
 * IT-005 / HT08. Conferência independente do aplicativo, sem importar o motor.
 * AC 2026. Só vetores sintéticos com divisões exatas. Não calcula declaração.
 * Lei 9.250, art. 16-A, §§ 1º a 6º, redação da Lei 15.270/2025.
 * https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15270.htm
 * https://www.gov.br/fazenda/pt-br/acesso-a-informacao/perguntas-frequentes/isencao-irpf/isencao-irpf/tributacao-minima-para-altas-rendas/como-funciona-a-tributacao-minima
 */
import assert from 'node:assert/strict';

// Valores em centavos. O percentual é representado por uma razão de inteiros.
// Os exemplos não resolvem arredondamentos de frações de centavo (TAX-004).
function minimum(base) {
  if (base <= 60_000_000n) return 0n;
  const numerator = base < 120_000_000n ? base - 60_000_000n : 60_000_000n;
  const product = base * numerator;
  assert.equal(product % 600_000_000n, 0n, 'vetor exige política de arredondamento');
  return product / 600_000_000n;
}

// Tabela do Ministério da Fazenda. Valores antes de créditos e antecipações.
const published = [
  [60_000_000n, 0n],
  [75_000_000n, 1_875_000n],
  [90_000_000n, 4_500_000n],
  [105_000_000n, 7_875_000n],
  [120_000_000n, 12_000_000n],
];
for (const [base, expected] of published) assert.equal(minimum(base), expected);

// Complementos manuais. Não atribuir estes resultados à Receita.
assert.equal(minimum(150_000_000n), 15_000_000n);
assert.throws(() => minimum(60_000_001n), /arredondamento/);
const gross = 90_000_000n;
const savingsInterest = 15_000_000n; // § 1º, IV
assert.equal(minimum(gross - savingsInterest), 1_875_000n);

// Créditos qualificados, não sobrepostos. Redutor do art. 16-B já apurado por fonte.
// O piso do § 4º é anterior à compensação do art. 6º-A, não posterior.
function adjustment({ due, exclusive, foreign, definitive, reducer, advance }) {
  const residual = minimum(gross) - due - exclusive - foreign - definitive - reducer;
  return (residual > 0n ? residual : 0n) - advance;
}
const credits = { due: 2_000_000n, exclusive: 300_000n, foreign: 200_000n,
  definitive: 100_000n, reducer: 400_000n, advance: 500_000n };
assert.equal(adjustment(credits), 1_000_000n);
assert.equal(adjustment({ ...credits, due: 5_000_000n }), -500_000n);
console.log('HT08: 5 referências oficiais e 5 verificações sintéticas passaram. Motor não habilitado.');
