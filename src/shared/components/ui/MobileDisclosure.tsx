import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

interface Props {
  title: string;
  /** Uma linha que diz o que há dentro. Aparece só no celular, com o bloco fechado. */
  summary?: string;
  icon?: ReactNode;
  headingLevel?: 'h2' | 'h3';
  headingId?: string;
  headingClassName?: string;
  /** Conteúdo sempre visível ao lado do título (só em telas maiores). */
  aside?: ReactNode;
  children: ReactNode;
}

/**
 * Bloco secundário que começa fechado no celular e fica sempre aberto a partir
 * de `sm`. O conteúdo continua no documento: só a apresentação muda.
 */
export default function MobileDisclosure({
  title, summary, icon, headingLevel: Heading = 'h2', headingId, headingClassName, aside, children,
}: Props) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  return (
    <>
      <div className="relative flex min-h-[44px] items-center gap-2 sm:min-h-0 sm:mb-4">
        {icon}
        <div className="min-w-0 flex-1">
          <Heading id={headingId} className={headingClassName ?? 'text-sm font-semibold text-quantum-fg'}>{title}</Heading>
          {summary && !open && <p className="text-xs text-quantum-fgMuted sm:hidden">{summary}</p>}
        </div>
        {aside && <div className="hidden sm:block">{aside}</div>}
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-quantum-fgMuted transition-transform sm:hidden ${open ? 'rotate-180' : ''}`} />
        {/* Cobre a linha toda: o alvo de toque é o cabeçalho inteiro. */}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={contentId}
          aria-label={`${open ? 'Ocultar' : 'Mostrar'} ${title}`}
          onClick={() => setOpen(value => !value)}
          className="absolute inset-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent sm:hidden"
        />
      </div>
      <div id={contentId} className={open ? 'mt-3 sm:mt-0' : 'hidden sm:block'}>{children}</div>
    </>
  );
}
