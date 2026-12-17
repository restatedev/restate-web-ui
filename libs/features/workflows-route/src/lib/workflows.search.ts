import type { InvocationStatus } from '@restate/data-access-admin-api-spec';
import {
  readStatus,
  type StatusNavItem,
} from '@restate/features-state-object-route';

export const WORKFLOW_STATUSES = [
  { id: 'running', label: 'Running' },
  { id: 'backing-off', label: 'Backing off' },
  { id: 'paused', label: 'Paused' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'queued', label: 'Queued', swatch: 'inbox' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'succeeded', label: 'Succeeded' },
  { id: 'failed', label: 'Failed' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'killed', label: 'Killed' },
] as const satisfies StatusNavItem<InvocationStatus | 'queued'>[];

const QUEUED_STATUSES: InvocationStatus[] = ['new', 'ready', 'yielded'];

export function readWorkflowStatus(searchParams: URLSearchParams) {
  const status = readStatus(searchParams, WORKFLOW_STATUSES);
  if (!status) return undefined;
  return {
    id: status,
    statuses: status === 'queued' ? QUEUED_STATUSES : [status],
  };
}
