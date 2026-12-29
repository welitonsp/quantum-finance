import { useLayoutEffect, useMemo, useState } from 'react';
import type { AllTransactionsState } from '../../hooks/useAllTransactions';
import { formatBRL } from '../../shared/types/money';
import { familyReview, searchPayments, type ExpenseKind } from './tax/familyReview';
import { canLink, excludedCredit, reconcileFamily } from './tax/familyReconciliation';
import { useReceiptChecks } from './useReceiptChecks';
import { suggestPeople } from './tax/receiptCheck';

export type ConfirmedExpenses = { health: number; education: number[]; count: number };

interface Props {
  history: AllTransactionsState;
  uid: string;
  year: number;
  dependents: number;
  payrollHealth: number;
  onPending?: (count: number) => void;
  onConfirmed?: (totals: ConfirmedExpenses) => void;
}

const person = (index: number) => index ? 'Dependente ' + index : 'Titular';

export default function FamilyReview(props: Props) {
  return <ReviewSession key={[props.uid, props.year, props.dependents].join(':')} {...props} />;
}

function ReviewSession({ history, uid, year, dependents, payrollHealth, onPending, onConfirmed }: Props) {
  const [limit, setLimit] = useState(5);
  const [review, setReview] = useState(new Map<string, string>());
  const [links, setLinks] = useState(new Map<string, string>());
  const [verified, setVerified] = useState(new Set<string>());
  const [manual, setManual] = useState(new Map<string, ExpenseKind>());
  const [query, setQuery] = useState('');
  const rows = useMemo(() => familyReview(history.transactions, uid, year, manual), [history.transactions, uid, year, manual]);
  const ready = !history.loading && !history.error && Boolean(uid);
  const matches = useMemo(() => ready ? searchPayments(history.transactions, uid, year, query) : [],
    [ready, history.transactions, uid, year, query]);
  const [previous, setPrevious] = useState(history.transactions);
  if (previous !== history.transactions) {
    setPrevious(history.transactions);
    setManual(new Map());
    setReview(new Map());
    setVerified(new Set());
    setLinks(new Map());
  }
  const people = useMemo(() => Array.from({ length: dependents + 1 }, (_, i) => person(i)), [dependents]);
  const { checks, count, reading, toggle, receiptsNeedingItemization } = useReceiptChecks(rows, uid);
  const { payments, groups, items, unresolved } = useMemo(() => reconcileFamily(rows, people, review, links, verified, receiptsNeedingItemization),
    [rows, people, review, links, verified, receiptsNeedingItemization]);
  const totals = useMemo(() => {
    const education = Array<number>(people.length).fill(0);
    let health = 0;
    let count = 0;
    if (ready) for (const item of items.values()) {
      if (!item.net) continue;
      if (item.row.kind === 'health') health += item.net;
      if (item.row.kind === 'education') education[people.indexOf(item.person)]! += item.net;
      count++;
    }
    return { health, education, count };
  }, [ready, items, people]);
  useLayoutEffect(() => { onConfirmed?.(totals); }, [onConfirmed, totals]);
  const suggested = suggestPeople(checks, review, people);
  const reviewed = rows.filter(row => row.reversal ? !unresolved.includes(row) : review.get(row.id)).length;
  const pendingCount = ready
    ? unresolved.length + rows.filter(row => {
      if (row.reversal) return false;
      const selection = review.get(row.id);
      if (!selection) return true;
      if (!people.includes(selection)) return false;
      const item = items.get(row.id);
      return !item || Boolean(item.issue);
    }).length
    : 0;
  useLayoutEffect(() => { onPending?.(pendingCount); }, [onPending, pendingCount]);
  function unlinkConfirmation(id: string) {
    setVerified(previous => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
  }
  return (
    <details className="rounded-xl border border-quantum-border px-4 text-sm text-quantum-fg">
      <summary className="cursor-pointer py-4 font-medium">
        Conferir saúde e educação
        {ready && rows.length > 0 && <span className="ml-2 inline-block text-xs tabular-nums text-quantum-fgMuted" role="status">
          {reviewed} de {rows.length} revisados
        </span>}
      </summary>
      <div className="space-y-3 pb-4">
        <p>Use apenas despesas que ainda não constam na folha, no informe ou nos campos manuais.</p>
        {reviewed > 0 && <p role="status">Alterar dependentes, saúde ou educação reinicia a conferência.</p>}
        {payrollHealth > 0 && <p className="rounded-lg bg-quantum-cardHover p-3">
          Saúde na ficha · {formatBRL(payrollHealth)}. Confira o informe por pessoa para não repetir IPASGO ou coparticipações.
        </p>}
        {ready && <details className="rounded-lg bg-quantum-cardHover px-3">
          <summary className="cursor-pointer py-3 font-medium">Buscar um pagamento</summary>
          <label className="block pb-3">
            Nome, data ou valor
            <input type="search" className="mt-1 block min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-card px-2"
              value={query} onChange={e => setQuery(e.target.value)} placeholder="Ex.: 350,00" />
          </label>
          {query.trim().length >= 2 && matches.filter(row => !manual.has(row.id)).length === 0 &&
            <p className="pb-3">Nenhum pagamento adicional encontrado. As sugestões automáticas aparecem abaixo.</p>}
          {matches.filter(row => !manual.has(row.id)).map(row => <div key={row.id} className="border-t border-quantum-border py-2">
            <p className="break-words">{row.label} · {row.date.split('-').reverse().join('/')} · {formatBRL(row.amount!)}</p>
            <button type="button" className="mr-4 min-h-11 text-quantum-accent" onClick={() =>
              setManual(last => new Map(last).set(row.id, 'health'))}>Revisar como saúde</button>
            <button type="button" className="min-h-11 text-quantum-accent" onClick={() =>
              setManual(last => new Map(last).set(row.id, 'education'))}>Revisar como educação</button>
          </div>)}
        </details>}
        {history.loading ? <p role="status">Consultando movimentações…</p> : history.error ?
          <button type="button" className="min-h-11 text-quantum-accent" onClick={history.reload}>Histórico indisponível. Tentar novamente</button>
          : rows.length === 0 ? <p>Nenhuma movimentação identificada pelos filtros. Confira também os informes e recibos.</p>
          : <>
            {onConfirmed && totals.count > 0 && <p className="font-medium" role="status">
              Na simulação: {totals.count} pagamento(s) · Saúde {formatBRL(totals.health)} · Educação {formatBRL(totals.education.reduce((a, b) => a + b, 0))} antes dos limites.
            </p>}
            {unresolved.length > 0 && <p role="alert">Devoluções a conferir · {unresolved.length}. Vincule o crédito ou marque “{excludedCredit}”.</p>}
            {count > 0 && <div className="space-y-1 rounded-lg bg-quantum-cardHover p-3">
              <button type="button" className="min-h-11 font-medium text-quantum-accent" onClick={toggle}>
                {reading ? 'Parar leitura' : 'Conferir PDFs e fotos'} · {checks.size}/{count}
              </button>
              <p>Leitura no dispositivo. Confira data e valor. Ao escolher um beneficiário, veja sugestões para recibos do mesmo nome.</p>
              {suggested.size > 0 && !reading && <button type="button" className="min-h-11 text-quantum-accent"
                onClick={() => setReview(current => new Map([...current, ...suggested]))}>
                Aplicar sugestões de beneficiário ({suggested.size})
              </button>}
            </div>}
            {groups.length > 0 && <div className="space-y-2 rounded-lg bg-quantum-cardHover p-3">
              <p>Totais sem a folha, antes dos limites fiscais.</p>
              {groups.map(group => <div key={group.name}>
                <p>{group.name} · Saúde {formatBRL(group.health)} · Educação {formatBRL(group.education)}</p>
                <p className="font-medium">Líquido conferido · Saúde {formatBRL(group.netHealth)} · Educação {formatBRL(group.netEducation)}</p>
                {group.pending > 0 && <p>Pagamentos fora do líquido por pendência · {group.pending}</p>}
              </div>)}
            </div>}
            <ul className="divide-y divide-quantum-border">
              {[...rows.filter(row => manual.has(row.id)), ...rows.filter(row => !manual.has(row.id))].slice(0, limit).map(row => {
                const item = items.get(row.id);
                const check = checks.get(row.id);
                return (
                <li key={row.id} className="space-y-1 py-3">
                  <div className="flex flex-wrap justify-between gap-2 font-medium">
                    <span className="min-w-0 break-words">{row.label}</span>
                    <span>{row.amount === null ? 'Valor a conferir' : formatBRL(row.amount)}</span>
                  </div>
                  <p className="text-xs text-quantum-fgMuted">
                    {row.date.split('-').reverse().join('/')} · {row.kind === 'education' ? 'Educação' : row.kind === 'health' ? 'Saúde' : 'Categoria ambígua'} · {row.receipt ? 'Com anexo' : 'Sem anexo'}
                  </p>
                  {row.receipt && <ReceiptButton path={row.receipt} />}
                  {check && <div className="rounded-lg border border-quantum-border p-2">
                    {check.ocr && <p>Leitura por imagem · Confira o original.</p>}
                    {check.screening && <p>{check.screening}</p>}
                    <p>{check.name ?? 'Beneficiário a conferir'} · {check.date?.split('-').reverse().join('/') ?? 'Sem data única'} · {check.amount === null ? 'Sem valor único' : formatBRL(check.amount)}</p>
                    {check.issues.length ? check.issues.map(issue => <p key={issue}>{issue}</p>) : <p>Data e valor coincidem com o lançamento.</p>}
                    {suggested.has(row.id) && <p>Sugestão · {suggested.get(row.id)}</p>}
                  </div>}
                  {row.reversal && <p>Possível reembolso ou estorno. Atribua primeiro o pagamento ao beneficiário. Só créditos únicos do mesmo ano e categoria podem ser vinculados.</p>}
                  {row.duplicate && <p>Possível duplicidade de data, descrição e valor. Confira os dois registros.</p>}
                  {row.reversal ? <select aria-label={'Destino de ' + row.label + ' em ' + row.date}
                    className="min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-card px-2"
                    value={unresolved.includes(row) ? '' : links.get(row.id) ?? ''}
                    onChange={e => {
                      const target = e.target.value;
                      unlinkConfirmation(links.get(row.id) ?? '');
                      unlinkConfirmation(target);
                      setLinks(previous => new Map(previous).set(row.id, target));
                    }}>
                    <option value="">Conferir devolução</option>
                    {payments.filter(p => canLink(row, p)).map(p => <option key={p.id} value={p.id}>
                      {review.get(p.id)} · {p.date.split('-').reverse().join('/')} · {p.label} · {formatBRL(p.amount!)}
                    </option>)}
                    <option>{excludedCredit}</option>
                  </select> : <select aria-label={'Conferência de ' + row.label + ' em ' + row.date}
                    className="min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-card px-2"
                    value={review.get(row.id) ?? ''} onChange={e => {
                      const value = e.target.value;
                      unlinkConfirmation(row.id);
                      setLinks(previous => new Map([...previous].filter(([, target]) => target !== row.id)));
                      setReview(previous => new Map(previous).set(row.id, value));
                    }}>
                    <option value="">A conferir</option>
                    {people.map(name => <option key={name}>{name}</option>)}
                    <option>Já consta na folha ou no ajuste</option>
                    <option>Duplicado</option>
                    <option>Reembolso ou estorno</option>
                    <option>Não se aplica</option>
                  </select>}
                  {item && <>
                    <p>Devoluções vinculadas · {formatBRL(item.refunded)}</p>
                    <label className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" disabled={Boolean(item.blockingIssue)} checked={!item.blockingIssue && verified.has(row.id)} onChange={e => {
                        if (e.target.checked) setVerified(previous => new Set(previous).add(row.id));
                        else unlinkConfirmation(row.id);
                      }} />
                      {onConfirmed ? 'Usar na simulação. Conferi elegibilidade, data, comprovante, beneficiário e reembolsos. Não há duplicidade.'
                          : 'Conferi o comprovante, o beneficiário e as devoluções do ano. O pagamento não consta na folha ou no ajuste.'}
                    </label>
                    <p>{item.issue ?? 'Líquido conferido de ' + formatBRL(item.net!)}</p>
                  </>}
                </li>
              );})}
            </ul>
            {limit < rows.length && <button type="button" className="min-h-11 text-quantum-accent" onClick={() => setLimit(n => n + 10)}>Ver mais lançamentos</button>}
          </>}
        <a className="underline" target="_blank" rel="noopener noreferrer" href="https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/manual-mir/pagamentos-ou-doacoes/despesas-dedutiveis">Conferir despesas dedutíveis na Receita Federal</a>
      </div>
    </details>
  );
}

function ReceiptButton({ path }: { path: string }) {
  const [status, setStatus] = useState<'idle' | 'opening' | 'failed'>('idle');
  async function open() {
    const tab = window.open('', '_blank');
    if (!tab) return setStatus('failed');
    tab.opener = null;
    setStatus('opening');
    try {
      const { getReceiptUrl } = await import('../../shared/services/supabase/receiptStorage');
      tab.location.href = await getReceiptUrl(path);
      setStatus('idle');
    } catch {
      tab.close();
      setStatus('failed');
    }
  }
  return <>
    <button type="button" className="min-h-11 font-medium text-quantum-accent" disabled={status === 'opening'}
      onClick={() => void open()}>{status === 'opening' ? 'Abrindo…' : 'Abrir comprovante'}</button>
    {status === 'failed' && <p role="alert">Não foi possível abrir o anexo. Confira a sessão e a permissão para abrir outra aba.</p>}
  </>;
}
