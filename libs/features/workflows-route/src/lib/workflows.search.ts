import {
  getInvocationStatusLabel,
  INVOCATION_STATUSES,
  TERMINAL_INVOCATION_STATUSES,
  type InvocationStatus,
} from '@restate/data-access-admin-api-spec';
import type { StatusNavItem } from '@restate/features-state-object-route';

interface WorkflowStatus extends StatusNavItem {
  statuses: InvocationStatus[];
}

const toWorkflowStatus = (status: InvocationStatus): WorkflowStatus => ({
  id: status,
  label: getInvocationStatusLabel(status) ?? status,
  statuses: [status],
  isNested: true,
});

const NOT_COMPLETED_STATUSES: InvocationStatus[] = [
  'scheduled',
  'new',
  'backing-off',
  'running',
  'suspended',
  'paused',
];

const COMPLETED_STATUSES: InvocationStatus[] = [
  'succeeded',
  'failed',
  'cancelled',
  'killed',
];

export const WORKFLOW_STATUSES: WorkflowStatus[] = [
  {
    id: 'not-completed',
    label: 'Not completed',
    hint: 'Includes Ready and Yielded',
    statuses: INVOCATION_STATUSES.filter(
      (status) => !TERMINAL_INVOCATION_STATUSES.includes(status),
    ),
    isGroup: true,
  },
  ...NOT_COMPLETED_STATUSES.map(toWorkflowStatus),
  {
    id: 'completed',
    label: 'Completed',
    statuses: TERMINAL_INVOCATION_STATUSES,
    isGroup: true,
  },
  ...COMPLETED_STATUSES.map(toWorkflowStatus),
];
