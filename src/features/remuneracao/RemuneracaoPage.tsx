import { Banknote } from 'lucide-react';
import { PageHeader } from '../../shared/components/ui/PageHeader';
import RemuneracaoPanel from './RemuneracaoPanel';
import { useNavigation } from '../../contexts/NavigationContext';
import { prefillFromPayrollSummary } from '../ir/tax/fromPayrollSummary';
import { offerPayrollPrefill } from '../ir/tax/payrollHandoff';
import type { AnnualTaxSummary } from './annualTaxSummary';

interface Props {
  uid: string;
}

/** Destino próprio no menu para a conferência local de contracheque e ficha anual do RHNet. */
export default function RemuneracaoPage({ uid }: Props) {
  const { setCurrentPage } = useNavigation();
  const openInIR = (summary: AnnualTaxSummary) => {
    const prefill = prefillFromPayrollSummary(summary);
    if (!prefill) return;
    offerPayrollPrefill(uid, prefill);
    setCurrentPage('ir');
  };
  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <PageHeader
        icon={Banknote}
        title="Remuneração"
        subtitle="Contracheque e ficha financeira anual do RHNet, conferidos neste dispositivo"
      />
      <RemuneracaoPanel uid={uid} onOpenInIR={openInIR} />
    </div>
  );
}
