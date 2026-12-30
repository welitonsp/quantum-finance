import { splitExempt } from './goPayroll';
import { useId, useState } from 'react';
import type { AnnualPayroll } from './parseRhnetAnnual';
import type { EarningChoices } from './annualEarningsComposition';
import { formatPayrollReportMoney } from './annualPayrollReport';
import {
  annualTaxSummary, annualTaxSummaryCsv, canSimulatePayroll, emptyIncomeTaxClassification, emptyTaxClassification, incomeTaxLabels,
  incomeTaxTypes, suggestIncomeTaxClassification, suggestTaxClassification, taxDeductionLabels, taxDeductionTypes,
  type AnnualTaxSummary, type IncomeTaxClassification, type TaxClassification,
} from './annualTaxSummary';
import SeriousIllnessGuide from './SeriousIllnessGuide';
import { deductionBasis, incomeBasis, type TaxBasis } from './taxBasis';
import { moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

export default function AnnualTaxSummaryPanel({
  payroll, earnings, classification, onClassificationChange, income, onIncomeChange, onOpenInIR, actionLabel, onAnalyzeGo,
}: {
  payroll: AnnualPayroll;
  earnings: EarningChoices;
  classification: TaxClassification;
  onClassificationChange: (next: TaxClassification) => void;
  income: IncomeTaxClassification;
  onIncomeChange: (next: IncomeTaxClassification) => void;
  /** Leva o resumo à aba Imposto de Renda para simular o ajuste anual (só em memória). */
  onOpenInIR?: (summary: AnnualTaxSummary) => void;
  actionLabel?: string;
  onAnalyzeGo?: (payroll: AnnualPayroll) => void;
}) {
  const title = useId();
  const [suggestionCount, setSuggestionCount] = useState<number | null>(null);
  const [incomeSuggestionCount, setIncomeSuggestionCount] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState(false);
  const { choices, suggested } = classification;
  const summary = annualTaxSummary(payroll, earnings, choices, income.choices);
  const exempt = summary && splitExempt(summary);
  const [analyzed, setAnalyzed] = useState(false);
  const classified = Object.keys(choices).length > 0;
  const incomeClassified = Object.keys(income.choices).length > 0;
  function suggestIncome() {
    const next = suggestIncomeTaxClassification(payroll, earnings, income);
    setIncomeSuggestionCount(next.suggested.size - income.suggested.size);
    onIncomeChange(next);
  }
  const control = 'block max-w-full rounded border border-quantum-fgMuted/50 bg-transparent px-2 py-1 text-sm';
  function suggest() {
    const next = suggestTaxClassification(payroll, classification);
    setSuggestionCount(next.suggested.size - suggested.size);
    onClassificationChange(next);
  }
  function download() {
    setDownloadError(false);
    const data = summary ? annualTaxSummaryCsv(summary) : null;
    if (!data) { setDownloadError(true); return; }
    let url: string | undefined;
    const link = document.createElement('a');
    try {
      url = URL.createObjectURL(new Blob(['﻿', data], { type: 'text/csv;charset=utf-8' }));
      link.href = url;
      link.download = `quantum-resumo-ir-${payroll.year}.csv`;
      document.body.appendChild(link);
      link.click();
    } catch {
      setDownloadError(true);
    } finally {
      link.remove();
      const objectUrl = url;
      if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }
  }
  return <section aria-labelledby={title} className={`space-y-3 ${moduleCard} p-4`}>
    <h3 id={title} className="font-semibold">Resumo para o Imposto de Renda</h3>
    <p className="text-sm text-quantum-fgMuted">Ano-calendário {payroll.year} · Confira as sugestões com o informe da fonte pagadora. A ficha não substitui o informe.</p>
    {!summary ? <p role="alert" className="text-sm">Os proventos ou descontos não fecham com os totais da ficha. Não foi possível montar o resumo.</p> : <>
      {onAnalyzeGo && <div className="flex flex-wrap items-center gap-3 rounded-xl bg-quantum-accentDim p-3 text-sm">
        <button type="button" className={modulePrimaryButton} onClick={() => {
          onAnalyzeGo(payroll);
          setAnalyzed(true);
          setIncomeSuggestionCount(null);
          setSuggestionCount(null);
        }}>Analisar pelo modelo de Goiás</button>
        <p className="min-w-0 flex-1 basis-60">Sugere os tipos de proventos e descontos em uma etapa. A AC4 de Goiás entra como extra isento. Suas escolhas são mantidas.</p>
      </div>}
      {analyzed && <p role="status" className="text-sm">Confira os valores abaixo. Rubricas sem identificação segura ficam para revisão.</p>}
      <dl aria-label="Rendimentos do ano" className="grid gap-2 text-sm sm:grid-cols-2">
        <div><dt>Rendimentos sem o 13º</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(summary.earnings.withoutDecimo)}</dd></div>
        {incomeTaxTypes.map(type => <div key={type}>
          <dt>{incomeTaxLabels[type]}</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(summary.income[type])}</dd>
        </div>)}
        <div><dt>13º salário</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(summary.earnings.decimo)}</dd></div>
      </dl>
      {exempt && exempt.allowances > 0 && <p className="text-sm">
        Dos isentos, <strong>{formatPayrollReportMoney(BigInt(exempt.allowances))}</strong> correspondem a diárias e ajudas de custo (quadro 4, item 3).
        {exempt.ac4 > 0 && <> A AC4 de {formatPayrollReportMoney(BigInt(exempt.ac4))} já está incluída nesse valor.</>}
      </p>}
      {summary.earnings.unclassified !== 0n && <p className="text-sm">Há {formatPayrollReportMoney(summary.earnings.unclassified)} em proventos sem tipo. Se parte for 13º, marque em Composição dos proventos para que ele saia dos rendimentos e entre na linha do 13º.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={suggestIncome} className={moduleSecondaryButton}>Sugerir tributação dos proventos pelo nome</button>
        {incomeClassified && <button type="button" onClick={() => { setIncomeSuggestionCount(null); onIncomeChange(emptyIncomeTaxClassification); }}
          className={moduleSecondaryButton}>Limpar tributação dos proventos</button>}
      </div>
      {incomeSuggestionCount !== null && <p className="text-sm">{incomeSuggestionCount === 0
        ? 'Nenhum provento a revisar teve nome reconhecido. Marque os restantes à mão.'
        : `${incomeSuggestionCount} ${incomeSuggestionCount === 1 ? 'provento recebeu' : 'proventos receberam'} uma tributação sugerida pelo nome. Confira antes de usar.`}</p>}
      {summary.pendingIncome > 0 && <p className="text-sm">Proventos a revisar: {summary.pendingIncome}.</p>}
      {summary.incomeRows.length > 0 && <details>
        <summary className="cursor-pointer text-sm font-medium">Revisar os proventos do ano</summary>
        <ul aria-label="Proventos do ano" className="mt-2 divide-y divide-quantum-fgMuted/20">
          {summary.incomeRows.map(row => <li key={row.index} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>{row.code} · {row.description}{income.suggested.has(row.index) && <span className="ml-1 text-quantum-fgMuted">(sugerido pelo nome · <Basis basis={incomeBasis(row.description, row.type)} />)</span>}</span>
            <span className="tabular-nums">{formatPayrollReportMoney(BigInt(row.value))}</span>
            <select aria-label={`Tributação do provento: ${row.code} ${row.description}, linha ${row.index + 1}`} className={control}
              value={row.type} onChange={event => {
                const choice = incomeTaxTypes.find(type => type === event.currentTarget.value);
                if (!choice) return;
                const nextSuggested = new Set(income.suggested);
                nextSuggested.delete(row.index);
                onIncomeChange({ choices: { ...income.choices, [row.index]: choice }, suggested: nextSuggested });
              }}>
              <option value="taxable">Tributável</option>
              <option value="exempt">Isento ou não tributável</option>
              <option value="pending">A revisar</option>
            </select>
          </li>)}
        </ul>
      </details>}
      {summary.incomeRows.length > 0 && <SeriousIllnessGuide rows={summary.incomeRows} income={income} onIncomeChange={onIncomeChange} />}
      <dl aria-label="Descontos do ano para o Imposto de Renda" className="grid gap-2 text-sm sm:grid-cols-2">
        {taxDeductionTypes.map(type => <div key={type}>
          <dt>{taxDeductionLabels[type]}</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(summary.deductions[type])}</dd>
        </div>)}
      </dl>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={suggest} className={moduleSecondaryButton}>Sugerir tipos dos descontos pelo nome</button>
        {classified && <button type="button" onClick={() => { setSuggestionCount(null); onClassificationChange(emptyTaxClassification); }}
          className={moduleSecondaryButton}>Limpar tipos dos descontos</button>}
      </div>
      {suggestionCount !== null && <p className="text-sm">{suggestionCount === 0
        ? 'Nenhum desconto sem tipo teve nome reconhecido. Classifique os restantes à mão.'
        : `${suggestionCount} ${suggestionCount === 1 ? 'desconto recebeu' : 'descontos receberam'} um tipo sugerido pelo nome. Confira antes de usar.`}</p>}
      {summary.pendingDeductions > 0 && <p className="text-sm">Descontos a revisar: {summary.pendingDeductions}.</p>}
      {summary.rows.length > 0 && <details>
        <summary className="cursor-pointer text-sm font-medium">Revisar os descontos do ano</summary>
        <ul aria-label="Descontos do ano" className="mt-2 divide-y divide-quantum-fgMuted/20">
          {summary.rows.map(row => <li key={row.index} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>{row.code} · {row.description}{suggested.has(row.index) && <span className="ml-1 text-quantum-fgMuted">(sugerido pelo nome · <Basis basis={deductionBasis(row.type)} />)</span>}</span>
            <span className="tabular-nums">{formatPayrollReportMoney(BigInt(row.value))}</span>
            <select aria-label={`Tipo de desconto para o IR: ${row.code} ${row.description}, linha ${row.index + 1}`} className={control}
              value={row.type} onChange={event => {
                const choice = taxDeductionTypes.find(type => type === event.currentTarget.value);
                if (!choice) return;
                const nextSuggested = new Set(suggested);
                nextSuggested.delete(row.index);
                onClassificationChange({ choices: { ...choices, [row.index]: choice }, suggested: nextSuggested });
              }}>
              {taxDeductionTypes.map(type => <option key={type} value={type}>{type === 'pending' ? 'A revisar' : taxDeductionLabels[type]}</option>)}
            </select>
          </li>)}
        </ul>
      </details>}
      <button type="button" onClick={download} className={moduleSecondaryButton}>Baixar resumo em CSV</button>
      <p className="text-sm text-quantum-fgMuted">O arquivo traz só o ano, os itens acima e os totais. Não inclui descrições das rubricas, nome, CPF nem o PDF original.</p>
      {downloadError && <p role="alert" className="text-sm">Não foi possível baixar o resumo. Tente novamente.</p>}
      {onOpenInIR && !canSimulatePayroll(summary) && <p role="alert" className="text-sm">
        Há totais negativos ou fora do limite de cálculo. Confira os estornos e as categorias antes de simular.
      </p>}
      {onOpenInIR && canSimulatePayroll(summary) && <button type="button" onClick={() => onOpenInIR(summary)}
        className={modulePrimaryButton}>{actionLabel ?? 'Simular o ajuste anual na aba Imposto de Renda'}</button>}
    </>}
  </section>;
}

/** IR-004b: fundamento ao lado do tipo sugerido; sem fundamento certo, "a revisar". */
function Basis({ basis }: { basis: TaxBasis | null }) {
  if (!basis) return <>fundamento a revisar</>;
  return <a className="underline" href={basis.url} target="_blank" rel="noreferrer noopener">{basis.norm}, {basis.provision}</a>;
}
