import { Banknote } from 'lucide-react';
import { ModuleHeader } from '../../shared/components/ui/ModuleLayout';
import RemuneracaoPanel, { type RemuneracaoMode } from './RemuneracaoPanel';
import { useNavigation } from '../../contexts/NavigationContext';
import { prefillFromPayrollSummary } from '../ir/tax/fromPayrollSummary';
import { offerPayrollPrefill } from '../ir/tax/payrollHandoff';
import type { AnnualTaxSummary } from './annualTaxSummary';

interface Props {
  uid: string;
  /** 'monthly' = aba Contracheque (página 'remuneracao'); 'annual' = aba Ficha anual (página 'remuneracao-anual'). */
  mode?: RemuneracaoMode;
}

export const REMUNERACAO_PAGES: Record<RemuneracaoMode, string> = { monthly: 'remuneracao', annual: 'remuneracao-anual' };

/** Remuneração: abas Contracheque e Ficha anual (e Imposto de Renda, página 'ir'), cada documento na sua aba. */
export default function RemuneracaoPage({ uid, mode = 'monthly' }: Props) {
  const { setCurrentPage } = useNavigation();
  const openInIR = (summary: AnnualTaxSummary) => {
    const prefill = prefillFromPayrollSummary(summary);
    if (!prefill) return;
    offerPayrollPrefill(uid, prefill);
    setCurrentPage('ir');
  };
  return (
    <div className="mx-auto w-full min-w-0 lg:max-w-none space-y-6">
      <ModuleHeader
        icon={Banknote}
        title="Remuneração"
        subtitle={mode === 'annual'
          ? 'Ficha financeira anual do RHNet, conferida neste dispositivo'
          : 'Contracheque mensal do RHNet, conferido neste dispositivo'}
      />
      <RemuneracaoPanel uid={uid} mode={mode} onOpenInIR={openInIR}
        onSwitchMode={next => setCurrentPage(REMUNERACAO_PAGES[next])} />
    </div>
  );
}
