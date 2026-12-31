import { createContext, useContext, useLayoutEffect } from 'react';

// Só o impacto mensal do cenário visível, nunca os campos pessoais do formulário.
export interface Scenario { label: string; monthly: number }
export const ScenarioSink = createContext<((value: Scenario | null) => void) | null>(null);

export function useActiveScenario(active: boolean, label: string, monthly: number | undefined) {
  const publish = useContext(ScenarioSink);
  useLayoutEffect(() => {
    if (!publish || !active || monthly === undefined || !Number.isSafeInteger(monthly) || monthly < 0) return;
    publish({ label, monthly });
    return () => publish(null);
  }, [active,label,monthly,publish]);
}
