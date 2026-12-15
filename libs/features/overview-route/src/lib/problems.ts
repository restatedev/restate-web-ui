import type {
  components,
  FilterItem,
} from '@restate/data-access-admin-api-spec';
import {
  toCompletedInvocationsBucketHref,
  toDeploymentInvocationsHref,
  toServiceStatusInvocationsHref,
} from '@restate/util-invocation-links';
import { getWaitingReason, type WaitingService } from './waitingTimes';

type AttentionGroup = components['schemas']['AttentionInvocationsGroupV2'];
type Wait = components['schemas']['WaitingInvocationsBlockedV2'];
export type ProblemKind = AttentionGroup['kind'] | 'blocking' | 'waiting';
export type Problem = Omit<AttentionGroup, 'kind'> & {
  kind: ProblemKind;
  services?: string[];
  reason?: string;
  wait?: Wait;
};
const HOUR_MS = 60 * 60_000;
const LONG_WAIT_MS = 5 * 60_000;
const ORDER: Record<ProblemKind, number> = {
  blocking: 0,
  'removed-deployment': 1,
  paused: 2,
  waiting: 3,
  failed: 4,
  retrying: 5,
  'retrying-running': 6,
  'running-long': 7,
};
export const MAX_ROWS = 10;
export const COLLAPSED_ROWS = 8;
export const EXPANDED_PAGE_SIZE = 100;

export function shouldLoadOverviewDetails(
  fromStats: boolean,
  total: number | undefined,
  isPartial: boolean,
) {
  return (
    fromStats &&
    !isPartial &&
    total !== undefined &&
    total > 0 &&
    total <= 50_000
  );
}

export function getLiveProblemCounts(
  groups: AttentionGroup[] | undefined,
  unavailable: string[],
) {
  if (
    !groups ||
    unavailable.some((check) =>
      ['attention', 'problems', 'deployments'].includes(check),
    )
  )
    return undefined;
  const counts = { paused: 0, backingOff: 0, missingDeployment: 0 };
  for (const group of groups) {
    if (group.kind === 'paused') counts.paused += group.count;
    if (group.kind === 'retrying') counts.backingOff += group.count;
    if (group.kind === 'removed-deployment')
      counts.missingDeployment += group.count;
  }
  return counts;
}

function waitingProblems(services: WaitingService[], asOf?: string): Problem[] {
  const end = Date.parse(asOf ?? '');
  return services.flatMap((service) =>
    service.blocked.flatMap((wait): Problem[] => {
      const {
        holder,
        example,
        oldestDueAt,
        blockedOn,
        invocations,
        recentlyDue,
      } = wait;
      const oldEnough =
        oldestDueAt && end - Date.parse(oldestDueAt) >= LONG_WAIT_MS;
      if (!oldEnough && holder?.status !== 'paused') return [];
      const key = example?.lockName;
      const reason =
        blockedOn === 'lock'
          ? `${key ?? 'Object key'} · ${holder ? `held by a ${holder.status} invocation` : 'holder unavailable'}`
          : blockedOn === 'unknown'
            ? 'Due in the inbox · reason unknown'
            : getWaitingReason([wait]);
      return [
        {
          kind: blockedOn === 'lock' ? 'blocking' : 'waiting',
          service: holder?.service ?? service.service,
          handler: holder?.handler,
          count: invocations,
          recent: recentlyDue,
          oldestAt: oldestDueAt,
          reason,
          wait,
        },
      ];
    }),
  );
}

export function getProblems(
  groups: AttentionGroup[],
  services: WaitingService[],
  waitingAsOf?: string,
): Problem[] {
  const byDeployment = new Map<string, Problem>();
  const problems = waitingProblems(services, waitingAsOf);
  for (const group of groups) {
    if (!group.count) continue;
    if (group.kind !== 'removed-deployment' || !group.deployment) {
      problems.push(group);
      continue;
    }
    const current = byDeployment.get(group.deployment);
    if (!current) {
      byDeployment.set(group.deployment, {
        ...group,
        byStatus: { ...group.byStatus },
        services: [group.service],
      });
      continue;
    }
    current.count += group.count;
    current.services?.push(group.service);
    const counts = current.byStatus ?? {};
    for (const [status, n] of Object.entries(group.byStatus ?? {}))
      counts[status] = (counts[status] ?? 0) + n;
  }
  for (const group of byDeployment.values()) {
    group.services?.sort();
    group.service = group.services?.[0] ?? group.service;
    problems.push(group);
  }
  return problems.sort(
    (a, b) =>
      ORDER[a.kind] - ORDER[b.kind] ||
      Number(Boolean(b.recent)) - Number(Boolean(a.recent)) ||
      b.count - a.count ||
      a.service.localeCompare(b.service) ||
      (a.handler ?? '').localeCompare(b.handler ?? '') ||
      (a.wait?.queueId ?? a.deployment ?? '').localeCompare(
        b.wait?.queueId ?? b.deployment ?? '',
      ),
  );
}

export function getVisibleProblems(problems: Problem[], limit: number) {
  return problems.length <= MAX_ROWS ? problems : problems.slice(0, limit);
}

export function getProblemHref(
  problem: Problem,
  baseUrl: string,
  linkParams: URLSearchParams,
  asOf?: string,
) {
  const options = { existingParams: linkParams };
  if (problem.wait?.holder)
    return `${baseUrl}/invocations/${encodeURIComponent(problem.wait.holder.id)}`;
  if (problem.wait?.queueId)
    return `${baseUrl}/flow-control/vqueues/${encodeURIComponent(problem.wait.queueId)}`;
  if (problem.kind === 'removed-deployment' && problem.deployment)
    return toDeploymentInvocationsHref(baseUrl, problem.deployment, {
      ...options,
      notCompletedOnly: true,
    });
  if (problem.kind === 'failed') {
    const end = asOf ? new Date(asOf) : new Date();
    return toCompletedInvocationsBucketHref(baseUrl, {
      start: new Date(end.getTime() - HOUR_MS),
      end,
      outcome: 'failed',
      service: problem.service,
      handler: problem.handler,
      ...options,
    });
  }
  const filters: FilterItem[] = [];
  if (problem.handler)
    filters.push({
      type: 'STRING_LIST',
      field: 'target_handler_name',
      operation: 'IN',
      value: [problem.handler],
    });
  if (problem.kind === 'retrying-running')
    filters.push({
      type: 'NUMBER',
      field: 'num_errors',
      operation: 'GREATER_THAN',
      value: 0,
    });
  const status =
    problem.kind === 'paused'
      ? 'paused'
      : problem.kind === 'retrying'
        ? 'backing-off'
        : problem.kind === 'running-long' || problem.kind === 'retrying-running'
          ? 'running'
          : 'inbox';
  return toServiceStatusInvocationsHref(baseUrl, problem.service, status, {
    ...options,
    filters,
    ...(problem.kind === 'running-long' && {
      sort: { field: 'transitioned_at', order: 'ASC' as const },
    }),
  });
}
