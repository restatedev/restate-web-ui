import {
  TERMINAL_INVOCATION_STATUSES,
  type components,
  type FilterItem,
} from '@restate/data-access-admin-api-spec';
import { checkSlaThresholds } from '@restate/features-system-health';
import {
  toCompletedInvocationsBucketHref,
  toDeploymentInvocationsHref,
  toInvocationsHref,
  toServiceStatusInvocationsHref,
} from '@restate/util-invocation-links';
import { getWaitingReason, type WaitingService } from './waitingTimes';

type AttentionGroup = components['schemas']['AttentionInvocationsGroupV2'];
type WaitingHolder = components['schemas']['WaitingInvocationsHolderV2'];

export const LONG_WAIT_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;

export const MAX_ROWS = 10;
export const COLLAPSED_ROWS = 8;

export type ProblemKind =
  | AttentionGroup['kind']
  | 'blocking'
  | 'waiting'
  | 'failure-rate';

export type Problem = Omit<AttentionGroup, 'kind'> & {
  kind: ProblemKind;
  handlers?: string[];
  services?: string[];
  excludedDeployments?: string[];
  reason?: string;
  holderStatuses?: string[];
  completed?: number;
};

const KIND_ORDER: Record<ProblemKind, number> = {
  blocking: 0,
  paused: 1,
  'removed-deployment': 1,
  failed: 2,
  'failure-rate': 2,
  retrying: 3,
  'retrying-running': 3,
  'running-long': 4,
  waiting: 4,
};

const MERGED_KINDS = new Set<ProblemKind>([
  'paused',
  'retrying',
  'retrying-running',
]);

const PINNED_KINDS = new Set<ProblemKind>(['paused', 'retrying']);

const STATUS_LABELS: Record<string, string> = {
  'backing-off': 'backing-off',
  paused: 'paused',
  running: 'running',
  suspended: 'suspended',
};

const FAILED_STATUSES = ['failed', 'cancelled', 'killed'];

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function getWaitTimes(service: WaitingService, count: number) {
  return {
    ...(service.recentlyDue !== undefined && {
      recent: Math.min(service.recentlyDue, count),
    }),
    ...(service.oldestDueAt && { oldestAt: service.oldestDueAt }),
  };
}

function waitedAtLeast(
  since: string | undefined,
  asOfTime: number,
  duration: number,
) {
  const waited = since ? asOfTime - Date.parse(since) : NaN;
  return waited >= duration;
}

export function describeHolders(holders: WaitingHolder[]) {
  const keys = holders.reduce((total, holder) => total + holder.keys, 0);
  const statuses = [
    ...new Set(
      holders
        .toSorted((a, b) => b.keys - a.keys)
        .map((holder) => STATUS_LABELS[holder.status]),
    ),
  ];
  const known = statuses.filter((status): status is string => Boolean(status));
  const subject = `${keys} ${keys === 1 ? 'key' : 'keys'} held by`;
  if (known.length === 0 || known.length < statuses.length) {
    return `${subject} other invocations`;
  }
  const list =
    known.length === 1
      ? known[0]
      : `${known.slice(0, -1).join(', ')} and ${known.at(-1)}`;
  return keys === 1 && known.length === 1
    ? `${subject} a ${list} invocation`
    : `${subject} ${list} invocations`;
}

function getBlockingProblems(
  waitingServices: WaitingService[],
  asOfTime: number,
): Problem[] {
  return waitingServices.flatMap((service): Problem[] => {
    const holders = (service.holders ?? []).filter((holder) =>
      holder.oldestAcquiredAt
        ? waitedAtLeast(holder.oldestAcquiredAt, asOfTime, LONG_WAIT_MS)
        : waitedAtLeast(service.oldestDueAt, asOfTime, LONG_WAIT_MS),
    );
    const [top] = holders.toSorted((a, b) => b.invocations - a.invocations);
    if (!top) return [];
    const byHandler = new Map<string, number>();
    for (const holder of holders) {
      if (!holder.handler) continue;
      byHandler.set(
        holder.handler,
        (byHandler.get(holder.handler) ?? 0) + holder.invocations,
      );
    }
    const handlers = [...byHandler]
      .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([handler]) => handler);
    const isNamed = holders.every(
      (holder) => holder.handler && holder.service === top.service,
    );
    const count = sum(holders.map((holder) => holder.invocations));
    return [
      {
        kind: 'blocking',
        service: top.service,
        ...(isNamed &&
          handlers[0] && {
            handler: handlers[0],
            ...(handlers.length > 1 && { handlers }),
          }),
        count,
        ...getWaitTimes(service, count),
        reason: describeHolders(holders),
        holderStatuses: [...new Set(holders.map((holder) => holder.status))],
      },
    ];
  });
}

function getLimitWaitProblems(
  waitingServices: WaitingService[],
  asOfTime: number,
): Problem[] {
  return waitingServices.flatMap((service): Problem[] => {
    const limits = service.blocked.filter(
      ({ blockedOn }) => blockedOn !== 'lock',
    );
    if (limits.length === 0) return [];
    if (!waitedAtLeast(service.oldestDueAt, asOfTime, LONG_WAIT_MS)) return [];
    const reason = getWaitingReason(limits);
    const count = sum(limits.map(({ invocations }) => invocations));
    return [
      {
        kind: 'waiting',
        service: service.service,
        count,
        ...getWaitTimes(service, count),
        ...(reason && { reason }),
      },
    ];
  });
}

function causeKey(group: AttentionGroup) {
  if (!MERGED_KINDS.has(group.kind) || !group.handler || !group.error) {
    return undefined;
  }
  return [
    group.kind,
    group.service,
    group.error.code ?? '',
    group.error.message,
  ].join('\x00');
}

function byCountThenName(a: AttentionGroup, b: AttentionGroup) {
  return (
    b.count - a.count ||
    a.service.localeCompare(b.service) ||
    (a.handler ?? '').localeCompare(b.handler ?? '')
  );
}

function oldestOf(groups: AttentionGroup[]) {
  return groups.flatMap(({ oldestAt }) => oldestAt ?? []).toSorted()[0];
}

function recentOf(groups: AttentionGroup[]) {
  return groups.every(({ recent }) => recent !== undefined)
    ? sum(groups.map(({ recent }) => recent ?? 0))
    : undefined;
}

function mergeHandlers(groups: AttentionGroup[]): Problem[] {
  const [top, ...rest] = groups.toSorted(byCountThenName);
  if (!top) return [];
  if (rest.length === 0) return [top];
  const members = [top, ...rest];
  const { recent: _recent, oldestAt: _oldestAt, ...shared } = top;
  const recent = recentOf(members);
  const oldestAt = oldestOf(members);
  return [
    {
      ...shared,
      count: sum(members.map(({ count }) => count)),
      handlers: members.flatMap(({ handler }) => handler ?? []),
      ...(recent !== undefined && { recent }),
      ...(oldestAt && { oldestAt }),
    },
  ];
}

function mergeByCause(groups: AttentionGroup[]): Problem[] {
  const single: Problem[] = [];
  const causes = new Map<string, AttentionGroup[]>();
  for (const group of groups) {
    const key = causeKey(group);
    if (key === undefined) {
      single.push(
        group.kind === 'failed'
          ? { ...group, recent: group.recent ?? group.count }
          : group,
      );
      continue;
    }
    causes.set(key, [...(causes.get(key) ?? []), group]);
  }
  return [...single, ...[...causes.values()].flatMap(mergeHandlers)];
}

function mergeByDeployment(groups: AttentionGroup[]): Problem[] {
  const deployments = new Map<string, AttentionGroup[]>();
  for (const group of groups) {
    const key = group.deployment ?? `\x00${group.service}`;
    deployments.set(key, [...(deployments.get(key) ?? []), group]);
  }
  return [...deployments.values()].map((members): Problem => {
    const byService = new Map<string, number>();
    for (const { service, count } of members) {
      byService.set(service, (byService.get(service) ?? 0) + count);
    }
    const services = [...byService]
      .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([service]) => service);
    const deployment = members[0]?.deployment;
    const oldestAt = oldestOf(members);
    return {
      kind: 'removed-deployment',
      service: services[0] ?? '',
      ...(services.length > 1 && { services }),
      ...(deployment && { deployment }),
      count: sum(members.map(({ count }) => count)),
      ...(oldestAt && { oldestAt }),
    };
  });
}

export function getFailureRateProblem(
  statusCounts: ReadonlyMap<string, number>,
): Problem | undefined {
  const issue = checkSlaThresholds(new Map(statusCounts)).find(
    ({ status }) => status === 'failed',
  );
  if (!issue) return undefined;
  const count = sum(
    FAILED_STATUSES.map((status) => statusCounts.get(status) ?? 0),
  );
  const completed = sum(
    TERMINAL_INVOCATION_STATUSES.map((status) => statusCounts.get(status) ?? 0),
  );
  return {
    kind: 'failure-rate',
    service: '',
    count,
    completed,
    ...(completed > 0 && { failureRate: count / completed }),
    reason: issue.label,
  };
}

function isNew(problem: Problem) {
  return (
    KIND_ORDER[problem.kind] < KIND_ORDER.waiting && (problem.recent ?? 0) > 0
  );
}

function byBandThenKind(a: Problem, b: Problem) {
  return (
    Number(isNew(b)) - Number(isNew(a)) ||
    KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
    b.count - a.count ||
    a.service.localeCompare(b.service) ||
    (a.handler ?? '').localeCompare(b.handler ?? '')
  );
}

export function getProblems(
  groups: AttentionGroup[],
  waitingServices: WaitingService[],
  waitingAsOf: string | undefined,
  failureRate?: Problem,
): Problem[] {
  const asOfTime = waitingAsOf ? Date.parse(waitingAsOf) : NaN;
  const pinned = groups.filter(({ kind }) => kind === 'removed-deployment');
  const deleted = [
    ...new Set(pinned.flatMap(({ deployment }) => deployment ?? [])),
  ].sort();
  const hasFailures = groups.some(({ kind }) => kind === 'failed');
  return [
    ...getBlockingProblems(waitingServices, asOfTime),
    ...mergeByCause(
      groups.filter(({ kind }) => kind !== 'removed-deployment'),
    ).map((problem) =>
      PINNED_KINDS.has(problem.kind) && deleted.length > 0
        ? { ...problem, excludedDeployments: deleted }
        : problem,
    ),
    ...mergeByDeployment(pinned),
    ...getLimitWaitProblems(waitingServices, asOfTime),
    ...(failureRate && !hasFailures ? [failureRate] : []),
  ]
    .filter(({ count }) => count > 0)
    .toSorted(byBandThenKind);
}

export function getVisibleProblems(problems: Problem[], isExpanded: boolean) {
  return isExpanded || problems.length <= MAX_ROWS
    ? problems
    : problems.slice(0, COLLAPSED_ROWS);
}

const BACKOFFS: FilterItem = {
  type: 'NUMBER',
  field: 'num_errors',
  operation: 'GREATER_THAN',
  value: 0,
};

function handlerFilters({ handler, handlers }: Problem): FilterItem[] {
  const names = handlers ?? (handler ? [handler] : []);
  return names.length > 0
    ? [
        {
          type: 'STRING_LIST',
          field: 'target_handler_name',
          operation: 'IN',
          value: names,
        },
      ]
    : [];
}

function deploymentFilters({ excludedDeployments }: Problem): FilterItem[] {
  return excludedDeployments && excludedDeployments.length > 0
    ? [
        {
          type: 'STRING_LIST',
          field: 'deployment',
          operation: 'NOT_IN',
          value: excludedDeployments,
        },
      ]
    : [];
}

const LIST_STATUSES: Partial<Record<ProblemKind, string>> = {
  paused: 'paused',
  retrying: 'backing-off',
  'retrying-running': 'running',
  'running-long': 'running',
  waiting: 'inbox',
};

function getHolderStatuses({ holderStatuses = [] }: Problem) {
  const known = holderStatuses.filter((status) => status !== 'unknown');
  return known.length > 0 ? known : 'inbox';
}

export function getProblemHref(
  problem: Problem,
  baseUrl: string,
  linkParams: URLSearchParams,
  asOf: string | undefined,
) {
  const options = { existingParams: linkParams };
  if (problem.kind === 'removed-deployment' && problem.deployment) {
    return toDeploymentInvocationsHref(baseUrl, problem.deployment, {
      ...options,
      notCompletedOnly: true,
    });
  }
  if (problem.kind === 'failure-rate') {
    return toInvocationsHref(baseUrl, 'failed', options);
  }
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
  const status =
    problem.kind === 'blocking'
      ? getHolderStatuses(problem)
      : (LIST_STATUSES[problem.kind] ?? 'inbox');
  return toServiceStatusInvocationsHref(baseUrl, problem.service, status, {
    ...options,
    filters: [
      ...handlerFilters(problem),
      ...deploymentFilters(problem),
      ...(problem.kind === 'retrying-running' ? [BACKOFFS] : []),
    ],
    ...(problem.kind === 'running-long' && {
      sort: { field: 'transitioned_at', order: 'ASC' as const },
    }),
  });
}

const PAUSED: FilterItem = {
  type: 'STRING_LIST',
  field: 'status',
  operation: 'IN',
  value: ['paused'],
};

export function getResumeFilters(problem: Problem): FilterItem[] | undefined {
  if (problem.kind === 'removed-deployment') {
    return problem.deployment
      ? [
          PAUSED,
          {
            type: 'STRING_LIST',
            field: 'deployment',
            operation: 'IN',
            value: [problem.deployment],
          },
        ]
      : undefined;
  }
  if (problem.kind !== 'paused') return undefined;
  return [
    PAUSED,
    {
      type: 'STRING_LIST',
      field: 'target_service_name',
      operation: 'IN',
      value: [problem.service],
    },
    ...handlerFilters(problem),
    ...deploymentFilters(problem),
  ];
}
