import { expect, it } from 'vitest';
import { workspaceFor, WORKSPACE_TABS } from './workspaceTabs';

it.each([
  ['timeline', 'hoje-projecoes'], ['copilot', 'dashboard'],
  ['quantum', 'dashboard'], ['shared-finance', 'planning'],
] as const)('abre %s dentro de %s sem uma aba própria', (detail, parent) => {
  const ids = WORKSPACE_TABS.flat().map(tab => tab.id);
  expect(ids).not.toContain(detail);
  expect(ids).toContain(parent);
  expect(workspaceFor(detail)).toBe(parent);
  expect(workspaceFor(parent)).toBe(parent);
});

it('mantém tarifas acessíveis em Análises', () => {
  expect(WORKSPACE_TABS.find(group => group[0]?.id === 'reports')?.map(tab => tab.id)).toContain('anti-tarifa');
});
