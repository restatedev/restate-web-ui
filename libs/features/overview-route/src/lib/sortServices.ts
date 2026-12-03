import type { ServiceSummary } from '@restate/data-access-admin-api-hooks';
import type { Deployment, Handler } from '@restate/data-access-admin-api-spec';
import type { SortDescriptor } from 'react-aria-components';
import {
  issuesSortScore,
  type ServiceIssue,
} from '@restate/features-system-health';

export type OverviewService = ServiceSummary & {
  handlers?: Handler[];
  metadata?: Record<string, string>;
};

export type ServiceWaiting = { due: number; oldestDueAt?: string };

function compareNumbers(a: number, b: number) {
  return a === b ? 0 : a < b ? -1 : 1;
}

function waitStartedAt(waiting?: ServiceWaiting) {
  return waiting?.oldestDueAt
    ? Date.parse(waiting.oldestDueAt)
    : Number.POSITIVE_INFINITY;
}

export function sortServices<T extends ServiceSummary>(
  services: T[],
  descriptor: SortDescriptor,
  invocationCounts?: Map<string, number>,
  serviceIssuesMap?: Map<string, ServiceIssue[]>,
  deploymentsMap?: Map<string, Deployment>,
  waitingByService?: Map<string, ServiceWaiting>,
  completedByService?: Map<string, { total: number }>,
): T[] {
  const { column, direction } = descriptor;
  const modifier = direction === 'descending' ? -1 : 1;
  return [...services].sort((a, b) => {
    switch (column) {
      case 'name':
        return modifier * a.name.localeCompare(b.name);
      case 'ty':
        return modifier * a.ty.localeCompare(b.ty);
      case 'revision':
        return modifier * (a.revision - b.revision);
      case 'created_at':
        return (
          modifier *
          ((new Date(
            deploymentsMap?.get(a.deployment_id)?.created_at ?? '',
          ).getTime() || 0) -
            (new Date(
              deploymentsMap?.get(b.deployment_id)?.created_at ?? '',
            ).getTime() || 0))
        );
      case 'invocations':
        return (
          modifier *
          ((invocationCounts?.get(a.name) ?? 0) -
            (invocationCounts?.get(b.name) ?? 0))
        );
      case 'completed':
        return (
          modifier *
          ((completedByService?.get(a.name)?.total ?? 0) -
            (completedByService?.get(b.name)?.total ?? 0))
        );
      case 'health':
        return (
          modifier *
          (issuesSortScore(serviceIssuesMap?.get(a.name) ?? []) -
            issuesSortScore(serviceIssuesMap?.get(b.name) ?? []))
        );
      case 'due':
        return (
          modifier *
          ((waitingByService?.get(a.name)?.due ?? 0) -
            (waitingByService?.get(b.name)?.due ?? 0))
        );
      case 'oldest_wait':
        return (
          modifier *
          compareNumbers(
            waitStartedAt(waitingByService?.get(b.name)),
            waitStartedAt(waitingByService?.get(a.name)),
          )
        );
      default:
        return 0;
    }
  });
}
