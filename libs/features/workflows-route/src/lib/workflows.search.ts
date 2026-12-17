import {
  INVOCATION_STATUSES,
  TERMINAL_INVOCATION_STATUSES,
  type InvocationStatus,
} from '@restate/data-access-admin-api-spec';
import {
  readStatus,
  type StatusNavItem,
} from '@restate/features-state-object-route';

interface WorkflowStatus extends StatusNavItem {
  statuses: InvocationStatus[];
}

const NOT_COMPLETED_STATUSES: WorkflowStatus[] = [
  { id: 'running', label: 'Running', statuses: ['running'] },
  { id: 'backing-off', label: 'Backing off', statuses: ['backing-off'] },
  { id: 'paused', label: 'Paused', statuses: ['paused'] },
  { id: 'suspended', label: 'Suspended', statuses: ['suspended'] },
  {
    id: 'queued',
    label: 'Queued',
    hint: 'New, ready, yielded or scheduled',
    swatch: 'inbox',
    statuses: ['new', 'ready', 'yielded', 'scheduled'],
  },
];

const COMPLETED_STATUSES: WorkflowStatus[] = [
  { id: 'succeeded', label: 'Succeeded', statuses: ['succeeded'] },
  { id: 'failed', label: 'Failed', statuses: ['failed'] },
  {
    id: 'cancelled',
    label: 'Cancelled',
    hint: 'Cancelled or killed',
    statuses: ['cancelled', 'killed'],
  },
];

const asChildren = (statuses: WorkflowStatus[]) =>
  statuses.map((status) => ({ ...status, level: 'child' as const }));

export const WORKFLOW_STATUSES: WorkflowStatus[] = [
  {
    id: 'not-completed',
    label: 'Not completed',
    level: 'parent',
    statuses: INVOCATION_STATUSES.filter(
      (status) => !TERMINAL_INVOCATION_STATUSES.includes(status),
    ),
  },
  ...asChildren(NOT_COMPLETED_STATUSES),
  {
    id: 'completed',
    label: 'Completed',
    level: 'parent',
    statuses: TERMINAL_INVOCATION_STATUSES,
  },
  ...asChildren(COMPLETED_STATUSES),
];

export function readWorkflowStatus(searchParams: URLSearchParams) {
  const id = readStatus(searchParams, WORKFLOW_STATUSES);
  return WORKFLOW_STATUSES.find((status) => status.id === id);
}
