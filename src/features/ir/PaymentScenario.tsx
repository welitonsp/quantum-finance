import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { parseBRLToCents } from '../transactions/transactionGroupUtils';
import { computeAnnualAdjustment, type AnnualInput } from './tax/taxEngine';

const options = {
  health: 'Saúde e plano de saúde',
  education: 'Educação por pessoa',
  pgbl: 'PGBL do titular',
};

type Kind = keyof typeof options;

function compare(base: AnnualInput, kind: Kind, person: number, amount: number) {
  const before = computeAnnualAdjustment(base);
  if (before.status !== 'complete' || !before.best || !before.complete) return null;
  const next = { ...base };
  if (kind === 'education') {
    const values = Array.from({ length: (base.dependents ?? 0) + 1 }, (_, i) => base.educationByPersonCents?.[i] ?? 0);
    if (values[person] === undefined) return null;
    values[person] += amount;
    next.educationByPersonCents = values;
  } else if (kind === 'health') {
    next.healthCents = (base.healthCents ?? 0) + amount;
  } else {
    next.privatePensionCents = (base.privatePensionCents ?? 0) + amount;
  }
  const after = computeAnnualAdjustment(next);
  if (after.status !== 'complete' || !after.best || !after.complete) return null;
  return {
    before: before.best, after: after.best,
    deduction: after.complete.deductionsCents - before.complete.deductionsCents,
    reduction: before.best.assessedTaxCents - after.best.assessedTaxCents,
  };
}

export default function PaymentScenario({ input, box, historical = false }: { input: AnnualInput; box: string; historical?: boolean }) {
  const [kind, setKind] = useState<Kind>('health');
  const [person, setPerson] = useState(0);
  const [raw, setRaw] = useState('');
  const amount = parseBRLToCents(raw);
  const valid = amount !== null && amount > 0 && amount <= 99_999_999_999;
  const result = valid ? compare(input, kind, person, amount) : null;
  const pension = kind === 'pgbl';
  return (
    <details className="rounded-lg border border-quantum-border px-3 text-sm text-quantum-fg">
      <summary className="cursor-pointer py-3 font-medium text-quantum-accent">{historical ? 'Quanto teria mudado no IR?' : 'Se eu pagar mais, quanto muda meu IR?'}</summary>
      <div className="space-y-3 pb-4">
        <p>Hipótese para {input.calendarYear}. {historical ? 'Compare apenas pagamentos que teriam ocorrido naquele ano.' : 'Use apenas valores adicionais que ainda não entraram no ajuste.'} Nada será gravado.</p>
        <label className="block">Tipo de pagamento
          <select className={box} value={kind} onChange={e => { setKind(e.target.value as Kind); setRaw(''); setPerson(0); }}>
            {Object.entries(options).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {kind === 'education' && <label className="block">Quem estuda?
          <select className={box} value={person} onChange={e => setPerson(Number(e.target.value))}>
            {Array.from({ length: (input.dependents ?? 0) + 1 }, (_, i) =>
              <option key={i} value={i}>{i === 0 ? 'Titular' : 'Dependente ' + i}</option>)}
          </select>
        </label>}
        <p className="text-quantum-fgMuted">
          {kind === 'health' && 'Informe só a parte elegível paga por você, descontados reembolsos do mesmo ano. Confira o informe por beneficiário e não repita o plano do contracheque.'}
          {kind === 'education' && 'Use mensalidades de ensino elegível. Exclua transporte, material e curso de idiomas. O teto é individual.'}
          {pension && 'Confirme a condição do titular em Outras deduções para simular o PGBL. VGBL não gera essa dedução. Confirme o regime e o prazo da instituição.'}
        </p>
        <label className="block">Valor adicional (R$)
          <input className={box} inputMode="decimal" autoComplete="off" placeholder="0,00" value={raw} onChange={e => setRaw(e.target.value)} />
        </label>
        <div aria-live="polite" className="space-y-1">
          {raw.trim() && !valid && <p>Informe de R$ 0,01 até R$ 999.999.999,99.</p>}
          {valid && !result && <p>Comparação indisponível. Confira o ajuste e a condição do titular.</p>}
          {valid && result && <>
            <p className="font-semibold">Redução estimada no IR anual de {formatBRL(result.reduction)}</p>
            <p>IR devido antes e depois, pelo melhor modelo em cada cenário</p>
            <p>{formatBRL(result.before.assessedTaxCents)} ({result.before.model === 'complete' ? 'completa' : 'simplificada'}) → {formatBRL(result.after.assessedTaxCents)} ({result.after.model === 'complete' ? 'completa' : 'simplificada'})</p>
            <p>Dedução adicional na completa de {formatBRL(result.deduction)}.</p>
            {result.deduction < amount && <p>O limite deixa {formatBRL(amount - result.deduction)} fora da dedução.</p>}
            {result.reduction === 0 && <p>O pagamento não reduz o imposto neste cenário.</p>}
            {pension ? <p>O aporte fica investido. {historical ? 'A redução simulada seria diferimento.' : 'A redução atual é diferimento.'} No resgate, o IR incide sobre o valor total. Avalie taxas e liquidez.</p>
              : <p>Custo após o efeito fiscal de {formatBRL(amount - result.reduction)}.</p>}
          </>}
        </div>
        <a className="underline" target="_blank" rel="noopener noreferrer"
          href={pension ? 'https://www.planalto.gov.br/ccivil_03/leis/l9532.htm#art11' : 'https://www.planalto.gov.br/ccivil_03/leis/l9250compilado.htm#art8'}>
          {pension ? 'Lei 9.532/1997, art. 11' : 'Lei 9.250/1995, art. 8º'}
        </a>
      </div>
    </details>
  );
}
