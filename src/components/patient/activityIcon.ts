import { CircleCheck, CircleX, ClipboardCheck, CloudCheck, type LucideIcon, Pencil, Plus, Undo2, UsersRound } from '@/components/icons';
import type { AuditEntry } from '@/data/types';

export const activityIcon: Record<AuditEntry['action'], LucideIcon> = {
  create: Plus, edit: Pencil, confirm: CircleCheck, reject: CircleX, acknowledge: ClipboardCheck, undo: Undo2, sync: CloudCheck, withdraw: Undo2, visit: UsersRound,
};
