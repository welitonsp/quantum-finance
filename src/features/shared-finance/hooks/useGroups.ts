import type { Group, GroupInvite, SharedExpense, SharedExpenseCreatePayload } from '../../../shared/types/shared';
import { useGroupsSupabase, useGroupInvitesSupabase, useGroupExpensesSupabase } from './useGroupsSupabase';

export interface UseGroupsReturn {
  groups: Group[];
  loading: boolean;
  createGroup: (name: string, description?: string) => Promise<string>;
  deleteGroup: (groupId: string) => Promise<void>;
  createInvite: (groupId: string, groupName: string, inviteeEmail: string, inviterDisplayName: string) => Promise<void>;
  checkGroupInvite: (groupId: string, email: string) => Promise<GroupInvite | null>;
  acceptInvite: (groupId: string, inviteId: string, displayName: string, email: string) => Promise<void>;
  rejectInvite: (groupId: string, inviteId: string) => Promise<void>;
}

export interface UseGroupInvitesReturn {
  invites: GroupInvite[];
  loading: boolean;
}

export interface UseGroupExpensesReturn {
  expenses: SharedExpense[];
  loading: boolean;
  addExpense: (groupId: string, payload: SharedExpenseCreatePayload) => Promise<void>;
  markSharePaid: (groupId: string, expenseId: string, memberUid: string) => Promise<void>;
  deleteExpense: (groupId: string, expenseId: string) => Promise<void>;
}

// ──────────────────────────────────────────────
// Hook de grupos
// ──────────────────────────────────────────────

// ──────────────────────────────────────────────
// Hook de convites enviados (para o dono do grupo ver)
// ──────────────────────────────────────────────

// ──────────────────────────────────────────────
// Hook de despesas do grupo
// ──────────────────────────────────────────────

export const useGroups: (uid: string) => UseGroupsReturn = useGroupsSupabase;
export const useGroupInvites: (groupId: string | null) => UseGroupInvitesReturn =
  useGroupInvitesSupabase;
export const useGroupExpenses: (groupId: string | null) => UseGroupExpensesReturn =
  useGroupExpensesSupabase;
