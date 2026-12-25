import { useId } from 'react';
import { Eye, EyeOff, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useTheme, type ThemePreference } from '../../contexts/ThemeContext';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { ModuleSection } from '../../shared/components/ui/ModuleLayout';

const THEMES: readonly { id: ThemePreference; label: string; hint: string; icon: LucideIcon }[] = [
  { id: 'light',  label: 'Claro',   hint: 'Fundo claro o tempo todo',         icon: Sun },
  { id: 'dark',   label: 'Escuro',  hint: 'Fundo escuro o tempo todo',        icon: Moon },
  { id: 'system', label: 'Sistema', hint: 'Segue o tema do aparelho',         icon: Monitor },
];

/**
 * Tema e valores escondidos. Só preferências deste aparelho, as mesmas do
 * topo da tela: nada é gravado no banco.
 */
export default function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  const { isPrivacyMode, togglePrivacy } = usePrivacy();
  const groupId = useId();
  const maskId = useId();

  return (
    <div className="space-y-4">
      <ModuleSection
        icon={Sun}
        iconClassName="text-amber-400"
        title={<span id={groupId}>Tema</span>}
        description="Vale só para este aparelho. O botão do topo da tela troca o mesmo tema."
      >
        <div role="radiogroup" aria-labelledby={groupId} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {THEMES.map(option => {
            const selected = theme === option.id;
            const Icon = option.icon;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTheme(option.id)}
                className={`flex min-h-[44px] items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
                  selected
                    ? 'border-quantum-accent bg-quantum-accent/10'
                    : 'border-quantum-border bg-quantum-bg hover:bg-quantum-cardHover'
                }`}
              >
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${selected ? 'bg-quantum-accent text-[var(--q-on-accent)]' : 'bg-quantum-bgSecondary text-quantum-fgMuted'}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-quantum-fg">{option.label}</span>
                  <span className="block text-xs text-quantum-fgMuted">{option.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </ModuleSection>

      <ModuleSection
        icon={isPrivacyMode ? EyeOff : Eye}
        iconClassName="text-amber-400"
        title="Esconder valores"
        description="Troca os valores em dinheiro por «••••» em todas as telas, para usar o app perto de outras pessoas. É o mesmo olho do topo da tela."
      >
        <div className="flex items-center justify-between gap-4 rounded-xl border border-quantum-border bg-quantum-bg p-3">
          <label htmlFor={maskId} className="text-sm font-medium text-quantum-fg">
            {isPrivacyMode ? 'Valores escondidos' : 'Valores visíveis'}
          </label>
          <button
            id={maskId}
            type="button"
            role="switch"
            aria-checked={isPrivacyMode}
            onClick={togglePrivacy}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-quantum-accent ${
              isPrivacyMode ? 'bg-quantum-accent' : 'bg-quantum-border'
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${isPrivacyMode ? 'translate-x-6' : 'translate-x-1'}`}
            />
          </button>
        </div>
      </ModuleSection>
    </div>
  );
}
