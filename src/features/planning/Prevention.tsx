import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { RecurringTask, SavingsGoal, Transaction } from '../../shared/types/transaction';
import { calendarFile, contracts, provision } from './preventionEngine';

const dateBR = (day: string) => day.split('-').reverse().join('/');
const panel = 'rounded-xl border border-quantum-border p-4 text-sm space-y-3 text-quantum-fg';

export function Reminder({ label, min, end }: { label: string; min: string; end?: string }) {
  const [day, setDay] = useState(end ?? '');
  const today = todayLocalISO();
  function download() {
    const data = calendarFile(label, day, new Date(), crypto.randomUUID());
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([data], { type: 'text/calendar;charset=utf-8' }));
    link.download = 'prazo-quantum.ics';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return <details className="mt-1 text-xs">
    <summary className="cursor-pointer py-3 text-quantum-accent">{end ? 'Lembrar renovação' : 'Garantia do produto'}</summary>
    {!end && <label className="block">Fim da garantia conforme o comprovante
      <input className="block min-h-11 max-w-full rounded border border-quantum-border bg-quantum-bgSecondary px-2" type="date" min={min} value={day} onChange={e => setDay(e.target.value)} />
    </label>}
    {day && day < min ? 'Confira a data da compra.' : day && day < today ? 'Prazo encerrado.' :
      <><p>Importe o arquivo na sua agenda. Ele inclui o nome e um alerta sete dias antes. O Quantum não salva o lembrete.</p>
      <button type="button" disabled={!day} onClick={download} className="min-h-11 font-semibold text-quantum-accent disabled:opacity-50">Baixar lembrete (.ics)</button></>}
  </details>;
}

export function Provisions({ goals, available }: { goals: SavingsGoal[]; available: number | null }) {
  const [selected, setSelected] = useState<string[]>([]);
  const today = todayLocalISO();
  const rows = goals.flatMap(g => {
    const plan = provision(g, today);
    return plan ? [{ ...g, ...plan }] : [];
  });
  if (!rows.length) return null;
  const total = rows.reduce((sum, r) => sum + (selected.includes(r.id) ? r.amount : 0), 0);
  return <details className={panel}>
    <summary className="cursor-pointer font-semibold">Simular provisões mensais</summary>
    <p>Selecione metas com prazo que ainda não entraram nas contas ou na fatura. A simulação vale só nesta tela e não movimenta dinheiro.</p>
    {rows.map(r => <label key={r.id} className="flex min-h-11 items-center gap-3">
      <input type="checkbox" checked={selected.includes(r.id)} onChange={() => setSelected(ids => ids.includes(r.id) ? ids.filter(id => id !== r.id) : [...ids, r.id])} />
      <span className="min-w-0 break-words">{r.name} · {dateBR(r.deadline!)} {r.deadline! < today && '· vencida'}
        <small className="block">Faltam {formatBRL(r.missing)} em {r.deposits} aporte(s), começando agora</small></span>
      <strong className="ml-auto">{formatBRL(r.amount)}</strong>
    </label>)}
    <p aria-live="polite">Reservar agora <strong>{formatBRL(total)}</strong> · {available === null ? 'Saldo livre ainda não confirmado' :
      <>Saldo após a reserva <strong>{formatBRL(available - total)}</strong></>}</p>
  </details>;
}

export function Contracts({ tasks, transactions }: { tasks: RecurringTask[]; transactions: Transaction[] }) {
  const today = todayLocalISO();
  const rows = contracts(tasks, transactions, today);
  if (!rows.length) return null;
  return <details className={panel}>
    <summary className="cursor-pointer font-semibold">Contratos a revisar ({rows.length})</summary>
    <p>Confira as datas finais das despesas fixas. Possíveis aumentos comparam uma cobrança de mesmo nome em cada um de dois meses consecutivos.</p>
    {rows.map(({ task, rise }) => <div className="border-t border-quantum-border pt-3 break-words" key={task.id}>
      <strong>{task.description}</strong>
      {rise && <p>De {formatBRL(rise.before)} para {formatBRL(rise.now)} (+{((rise.now / rise.before - 1) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%). Se durar 12 meses, são mais {formatBRL(rise.annual)}. Confira o contrato antes de renegociar.</p>}
      {task.endDate && <> · Até {dateBR(task.endDate)}<Reminder label={'Revisar contrato de ' + task.description} min={today} end={task.endDate} /></>}
    </div>)}
  </details>;
}
