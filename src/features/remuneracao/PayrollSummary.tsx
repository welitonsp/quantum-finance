import { ArrowDownRight, ArrowUpRight, Wallet } from 'lucide-react';
import './payrollSummary.css';

type Props = {
  net: string;
  gross: string;
  discounts: string;
  percentage?: string;
  partial?: boolean;
};

/** A apresentação recebe somente os textos já formatados, inclusive no modo privado. */
export default function PayrollSummary({ net, gross, discounts, percentage, partial }: Props) {
  const annual = percentage !== undefined;
  return <div className="payroll-summary min-w-0">
    <dl className="relative isolate grid overflow-hidden rounded-2xl text-sm font-medium text-white">
      <div>
        <dt><Wallet size={17} aria-hidden="true" />{annual ? 'Líquido na ficha' : 'Líquido'}
          {partial && <span className="rounded-full bg-white/10 px-2 py-1 text-xs">Parcial</span>}
        </dt>
        <dd className="text-[#b2f6d3]">{net}</dd>
      </div>
      <div>
        <dt><ArrowUpRight size={17} aria-hidden="true" />{annual ? 'Bruto na ficha' : 'Bruto'}</dt>
        <dd>{gross}</dd>
      </div>
      <div>
        <dt><ArrowDownRight size={17} aria-hidden="true" />{annual ? 'Descontos em folha' : 'Descontos'}</dt>
        <dd>{discounts}</dd>
        {annual && <>
          <dt className="sr-only">Percentual descontado</dt>
          <dd className="text-xs text-[#d0e8dc]">{percentage}{percentage.endsWith('%') && ' do bruto'}</dd>
        </>}
      </div>
    </dl>
  </div>;
}
