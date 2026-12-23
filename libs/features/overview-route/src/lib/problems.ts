import type {
  components,
  FilterItem,
} from '@restate/data-access-admin-api-spec';
import { getVqueueGateLabel } from '@restate/features-vqueue-ui';
import type { ServiceIssue } from '@restate/features-system-health';
import {
  formatDurations,
  formatNumber,
  formatPercentageWithoutFraction,
  formatPlurals,
} from '@restate/util-intl';
import {
  toDeploymentInvocationsHref,
  toServiceStatusInvocationsHref,
} from '@restate/util-invocation-links';
import { getDuration } from '@restate/util-snapshot-time';
import { formatOldestWait, getOldestDueAt } from './waitingTimes';

type Attention = components['schemas']['AttentionInvocationsV2Response'];
type AttentionGroup = components['schemas']['AttentionInvocationsGroupV2'];
type AttentionHandler = components['schemas']['AttentionInvocationsHandlerV2'];
type Cause = components['schemas']['AttentionInvocationsCauseV2'];
type Waiting = components['schemas']['WaitingInvocationsV2Response'];
type Wait = components['schemas']['WaitingInvocationsBlockedV2'];

export type ProblemKind =
  | AttentionGroup['kind']
  | 'failing'
  | 'stopped'
  | 'deployment'
  | 'key'
  | 'capacity'
  | 'limit'
  | 'waiting'
  | 'running-long';
export type ProblemSeverity = 'high' | 'medium' | 'low';
export type ProblemTarget = {
  service: string;
  handler?: string;
  count: number;
};
type ProblemLink =
  | { type: 'invocation'; id: string }
  | { type: 'queue'; id: string }
  | { type: 'deployment'; id: string }
  | { type: 'objects'; status?: string }
  | {
      type: 'invocations';
      status: string | string[];
      anyHandler?: boolean;
      sortField?: string;
      filters?: FilterItem[];
    };

export interface Problem {
  id: string;
  kind: ProblemKind;
  severity: ProblemSeverity;
  isStale?: boolean;
  title: string;
  details: string[];
  count: number;
  countIsPartial?: boolean;
  blocked: number;
  targets: ProblemTarget[];
  causes: Cause[];
  since?: string;
  link: ProblemLink;
}

export interface ProblemSources {
  attention?: Attention;
  waiting?: Waiting;
  latestDeployments?: ReadonlyMap<string, string>;
}

const MINUTE_MS = 60_000;
const LONG_WAIT_MS = 5 * MINUTE_MS;
const CAPACITY_WAIT_MS = MINUTE_MS;
const SILENCE_MS = 5 * MINUTE_MS;
const STEADY_WORK_MS = 15 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
const NEARLY_ALL = 0.9;
const FULL_WINDOW_MS = 60 * MINUTE_MS;
const BLIP_MS = MINUTE_MS;
const BLIP_COUNT = 5;
const MIN_HISTORY = 20;
const MAX_MISSED_COMPLETIONS = 100;

const SEVERITIES: Record<ProblemSeverity, number> = {
  high: 0,
  medium: 1,
  low: 2,
};
const KIND_ORDER: Record<ProblemKind, number> = {
  capacity: 0,
  stopped: 1,
  failing: 2,
  paused: 3,
  deployment: 4,
  key: 5,
  retrying: 6,
  'backing-off': 7,
  waiting: 8,
  limit: 9,
  'running-long': 10,
};
const ISSUE_STATUS: Partial<Record<ProblemKind, string>> = {
  paused: 'Paused',
  'backing-off': 'Backing off',
  retrying: 'Failing attempts',
  failing: 'Failing',
};
const INBOX_STATUSES = ['new', 'scheduled', 'ready', 'yielded'];
const FINISHED_STATUSES = new Set([
  'succeeded',
  'failed',
  'cancelled',
  'killed',
]);

export const MAX_ROWS = 10;
export const COLLAPSED_ROWS = 8;
export const EXPANDED_PAGE_SIZE = 100;

type Target = { service: string; handler?: string };

function targetKey({ service, handler }: Target) {
  return JSON.stringify([service, handler ?? null]);
}

function sum<T>(items: Iterable<T>, value: (item: T) => number) {
  let total = 0;
  for (const item of items) total += value(item);
  return total;
}

function groupBy<T>(items: Iterable<T>, key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

export function formatCount({
  count,
  countIsPartial,
}: {
  count: number;
  countIsPartial?: boolean;
}) {
  return `${formatNumber(count)}${countIsPartial ? '+' : ''}`;
}

function plural(count: number, one: string, other = `${one}s`) {
  return `${formatNumber(count)} ${formatPlurals(count, { one, other })}`;
}

function addDetail(details: string[], text: string) {
  details.push(
    details.length > 0 ? text : text.charAt(0).toUpperCase() + text.slice(1),
  );
}

function getAge(at: string | undefined, asOf: string) {
  return at ? Date.parse(asOf) - Date.parse(at) : undefined;
}

function formatAge(at: string | undefined, asOf: string) {
  const age = getAge(at, asOf);
  if (age === undefined || age < MINUTE_MS) return formatOldestWait(at, asOf);
  return formatDurations(getDuration(Math.floor(age / MINUTE_MS) * MINUTE_MS));
}

export function getCauseTitle({ message, restateCode }: Cause) {
  if (restateCode === 'RT0016') return 'Journal mismatch';
  if (restateCode === 'RT0011') return 'Pinned to an unregistered deployment';
  if (restateCode === 'RT0001') {
    const timeout = message.match(/\((\d+\w+)\)/)?.[1];
    return `No response within the abort timeout${timeout ? ` (${timeout})` : ''}`;
  }
  const url =
    restateCode === 'RT0010'
      ? message.match(/'(https?:\/\/[^']+?)\/?'/)?.[1]
      : undefined;
  if (url) return `Network error calling ${url}`;
  return message || 'No error message';
}

function getMainCause(causes: Cause[]) {
  const [main] = causes;
  return main && main.count * 2 >= sum(causes, ({ count }) => count)
    ? main
    : undefined;
}

function getMergeKey(
  item: Target & { causes: Cause[] },
  errorsAreAvailable: boolean,
) {
  if (item.causes.length === 0 && errorsAreAvailable) return '';
  const cause = getMainCause(item.causes);
  return cause?.message && cause.restateCode !== 'RT0016'
    ? cause.key
    : targetKey(item);
}

function groupByCause<T extends Target & { causes: Cause[] }>(
  items: T[],
  selectable: Target[],
  { unavailable }: Attention,
): { key: string; members: T[] }[] {
  const groups = groupBy(items, (item) =>
    getMergeKey(item, !unavailable?.includes('errors')),
  );
  return [...groups].flatMap(([key, members]) => {
    const keys = new Set(members.map(targetKey));
    const services = new Set(members.map(({ service }) => service));
    const handlers = new Set(members.map(({ handler }) => handler));
    const isExact = selectable.every(
      (item) =>
        !services.has(item.service) ||
        !handlers.has(item.handler) ||
        keys.has(targetKey(item)),
    );
    return isExact
      ? [{ key, members }]
      : [...groupBy(members, ({ service }) => service)].map(
          ([service, items]) => ({ key: `${key} ${service}`, members: items }),
        );
  });
}

function mergeCauses(members: { count: number; causes: Cause[] }[]) {
  const weights = new Map<string, number>();
  const causes = new Map<string, Cause>();
  for (const member of members) {
    const sampled = sum(member.causes, ({ count }) => count);
    for (const cause of member.causes) {
      weights.set(
        cause.key,
        (weights.get(cause.key) ?? 0) + (member.count * cause.count) / sampled,
      );
      const current = causes.get(cause.key);
      causes.set(
        cause.key,
        current
          ? {
              ...current,
              count: current.count + cause.count,
              firstAt: getOldestDueAt([current.firstAt, cause.firstAt]),
            }
          : cause,
      );
    }
  }
  return [...causes.values()].sort(
    (a, b) =>
      (weights.get(b.key) ?? 0) - (weights.get(a.key) ?? 0) ||
      a.key.localeCompare(b.key),
  );
}

function magnitude(count: number) {
  return Math.floor(Math.log2(Math.max(1, count)));
}

function toTargets(members: (Target & { count: number })[]) {
  return members
    .map(({ service, handler, count }) => ({ service, handler, count }))
    .sort(
      (a, b) =>
        magnitude(b.count) - magnitude(a.count) ||
        a.service.localeCompare(b.service) ||
        (a.handler ?? '').localeCompare(b.handler ?? ''),
    );
}

function sumDeployments(
  service: string,
  status: string,
  { attention, latestDeployments }: ProblemSources,
) {
  const latest = { affected: 0, total: 0 };
  const earlier = { affected: 0, total: 0 };
  for (const { id, byStatus, ...deployment } of attention?.deployments ?? []) {
    if (deployment.service !== service) continue;
    const affected = byStatus[status] ?? 0;
    if (id === latestDeployments?.get(service)) {
      latest.affected += affected;
      latest.total += sum(Object.values(byStatus), (count) => count);
    } else {
      earlier.affected += affected;
      earlier.total += affected + (byStatus.succeeded ?? 0);
    }
  }
  return { latest, earlier };
}

type DeploymentSides = ReturnType<typeof sumDeployments>;

function getDeploymentRates(sides: DeploymentSides[]) {
  const getRate = (side: 'latest' | 'earlier') =>
    sum(sides, (item) => item[side].affected) /
    sum(sides, (item) => item[side].total);
  return { rate: getRate('latest'), earlierRate: getRate('earlier') };
}

function isMuchWorse(rate: number, earlierRate: number) {
  return rate >= earlierRate * 2 && rate - earlierRate >= 0.1;
}

function getDeploymentSides(
  service: string,
  status: string,
  count: number,
  sources: ProblemSources,
) {
  const { latest, earlier } = sumDeployments(service, status, sources);
  const affected = latest.affected + earlier.affected;
  const isFromOtherHandlers =
    earlier.affected > 0 && count < affected * NEARLY_ALL;
  if (
    isFromOtherHandlers ||
    affected < count * NEARLY_ALL ||
    latest.affected < 3 ||
    earlier.total < MIN_HISTORY
  )
    return undefined;
  const { rate, earlierRate } = getDeploymentRates([{ latest, earlier }]);
  return isMuchWorse(rate, earlierRate) ? { latest, earlier } : undefined;
}

function getRegression(handler: AttentionHandler, sources: ProblemSources) {
  const { attention, latestDeployments } = sources;
  const { service, failed, failedDeployments, causes } = handler;
  const latestId = latestDeployments?.get(service);
  const createdAt = attention?.deployments.find(
    (deployment) =>
      deployment.id === latestId && deployment.service === service,
  )?.createdAt;
  const failedOnLatest =
    failedDeployments?.find(({ id }) => id === latestId)?.count ?? 0;
  if (
    !createdAt ||
    !attention?.completedSince ||
    Date.parse(createdAt) < Date.parse(attention.completedSince) ||
    failed < 3 ||
    failedOnLatest === 0 ||
    failedOnLatest < sum(causes, ({ count }) => count) * NEARLY_ALL
  )
    return undefined;
  const sides = sumDeployments(service, 'failed', sources);
  const { latest, earlier } = sides;
  if (earlier.total < MIN_HISTORY) return undefined;
  const { rate, earlierRate } = getDeploymentRates([sides]);
  const usual =
    (getEarlierFailureRate(handler) ?? earlierRate) * handler.completed;
  const asOf = Date.parse(attention.asOf);
  const usualSinceRelease =
    (usual * (asOf - Date.parse(createdAt))) /
    (asOf - Date.parse(attention.completedSince));
  if (failed - usual < Math.max(usualSinceRelease, 4 * Math.sqrt(usual)))
    return undefined;
  const expected =
    ((earlier.affected + 1) / (earlier.total + 2)) * latest.total;
  return latest.affected >= (rate >= 0.5 ? 3 : 5) &&
    isMuchWorse(rate, earlierRate) &&
    latest.affected >= expected + 4 * Math.sqrt(expected)
    ? sides
    : undefined;
}

function compareRegressions(
  handlers: AttentionHandler[],
  sources: ProblemSources,
) {
  const regressions = new Map<string, DeploymentSides>();
  for (const handler of handlers) {
    const sides = getRegression(handler, sources);
    if (!sides) return undefined;
    regressions.set(handler.service, sides);
  }
  const sides = [...regressions.values()];
  const isFromOtherHandlers =
    sum(handlers, ({ retainedCompleted }) => retainedCompleted) <
    sum(sides, ({ latest, earlier }) => latest.total + earlier.total) *
      NEARLY_ALL;
  return { rates: isFromOtherHandlers ? undefined : getDeploymentRates(sides) };
}

function compareDeployments(
  members: (Target & { count: number })[],
  status: string,
  sources: ProblemSources,
) {
  const services = groupBy(members, ({ service }) => service);
  const sides = [...services].flatMap(([service, items]) => {
    const count = sum(items, (item) => item.count);
    const evidence = getDeploymentSides(service, status, count, sources);
    return evidence ? [{ ...evidence, count }] : [];
  });
  const covered = sum(sides, ({ count }) => count);
  if (!covered || covered < sum(members, ({ count }) => count) * NEARLY_ALL)
    return undefined;
  return getDeploymentRates(sides);
}

function isBlip(group: AttentionGroup, asOf: string) {
  if (group.kind !== 'backing-off' || group.count >= BLIP_COUNT) return false;
  const age = getAge(
    getOldestDueAt(group.causes.map(({ firstAt }) => firstAt)),
    asOf,
  );
  return age !== undefined && age < BLIP_MS;
}

function getFailingProblems(
  kind: AttentionGroup['kind'],
  sources: ProblemSources,
  attention: Attention,
): Problem[] {
  const selectable = attention.groups.filter((group) => group.kind === kind);
  const unregistered = new Set(
    attention.deployments
      .filter(({ isRegistered }) => !isRegistered)
      .map(({ service }) => service),
  );
  const groups = selectable.filter(
    (group) =>
      !isBlip(group, attention.asOf) &&
      !(
        unregistered.has(group.service) &&
        group.causes.length > 0 &&
        group.causes.every(({ restateCode }) => restateCode === 'RT0011')
      ),
  );
  return groupByCause(groups, selectable, attention).map(
    ({ key, members }): Problem => {
      const targets = toTargets(members);
      const causes = mergeCauses(members);
      const [cause] = causes;
      const count = sum(members, (member) => member.count);
      const countIsPartial = members.some((member) => member.countIsPartial);
      const recent = sum(members, (member) => member.recent ?? 0);
      const isMismatch = cause?.restateCode === 'RT0016';
      const byDeployment = compareDeployments(members, kind, sources);
      const running = sum(attention.handlers, (handler) => handler.running);
      const details =
        kind === 'paused'
          ? [
              recent === count
                ? 'All paused in the last hour'
                : recent > 0
                  ? `${formatNumber(recent)} paused in the last hour`
                  : 'None paused in the last hour',
            ]
          : kind === 'backing-off'
            ? []
            : [
                `${formatCount({ count, countIsPartial })} of ${formatNumber(Math.max(running, count))} running retry without backing off`,
              ];
      if (byDeployment)
        addDetail(
          details,
          byDeployment.earlierRate === 0
            ? 'only on the latest deployment'
            : 'more often on the latest deployment',
        );
      return {
        id: `${kind} ${key}`,
        kind,
        severity:
          isMismatch || (byDeployment && (kind !== 'paused' || recent > 0))
            ? 'high'
            : 'medium',
        isStale: kind === 'paused' && recent === 0,
        title: cause ? getCauseTitle(cause) : 'No error details',
        details,
        count,
        countIsPartial,
        blocked: 0,
        targets,
        causes,
        since:
          kind === 'backing-off'
            ? getOldestDueAt(causes.map(({ firstAt }) => firstAt))
            : getOldestDueAt(members.map(({ oldestAt }) => oldestAt)),
        link: {
          type: 'invocations',
          status: kind === 'retrying' ? 'running' : kind,
        },
      };
    },
  );
}

function getEarlierFailureRate({
  completed,
  failed,
  retainedCompleted,
  retainedFailed,
}: AttentionHandler) {
  const earlier = Math.max(0, retainedCompleted - completed);
  return earlier >= MIN_HISTORY
    ? Math.max(0, retainedFailed - failed) / earlier
    : undefined;
}

function getFailureChange(handler: AttentionHandler) {
  const { completed, failed } = handler;
  const rate = completed ? failed / completed : 0;
  const earlierRate = getEarlierFailureRate(handler);
  const expected = (earlierRate ?? 0) * completed;
  const isRaised =
    (failed >= 3 && rate >= 0.5) ||
    (failed >= 5 &&
      (earlierRate === undefined
        ? rate >= 0.1
        : rate >= earlierRate * 2 &&
          rate - earlierRate >= 0.02 &&
          failed >= expected + 3 * Math.sqrt(expected)));
  return { rate, earlierRate, isRaised };
}

function getCompletionProblems(
  sources: ProblemSources,
  attention: Attention,
): Problem[] {
  const { completedSince, asOf } = attention;
  if (!completedSince) return [];
  const selectable = attention.handlers.filter(({ failed }) => failed > 0);
  const window = formatWindow(attention);
  return [true, false].flatMap((isRaised) =>
    groupByCause(
      selectable.filter((handler) => {
        const change = getFailureChange(handler);
        const isWorse =
          change.isRaised || getRegression(handler, sources) !== undefined;
        return isRaised
          ? isWorse
          : !isWorse && change.rate >= 0.1 && handler.failed >= 5;
      }),
      selectable,
      attention,
    ).map(({ key, members }): Problem => {
      const failures = members.map((member) => ({
        ...member,
        count: member.failed,
      }));
      const targets = toTargets(failures);
      const causes = mergeCauses(failures);
      const [cause] = causes;
      const count = sum(members, ({ failed }) => failed);
      const total = {
        ...(members[0] as AttentionHandler),
        failed: count,
        completed: sum(members, ({ completed }) => completed),
        retainedCompleted: sum(members, (item) => item.retainedCompleted),
        retainedFailed: sum(members, (item) => item.retainedFailed),
      };
      const { rate, earlierRate } = getFailureChange(total);
      const regression = compareRegressions(members, sources);
      const byDeployment = compareDeployments(
        members.map((member) => ({ ...member, count: member.retainedFailed })),
        'failed',
        sources,
      );
      return {
        id: `failing ${isRaised} ${key}`,
        kind: 'failing',
        severity: isRaised ? 'high' : 'low',
        title: cause ? getCauseTitle(cause) : 'Failed invocations',
        details: regression?.rates
          ? [
              `${formatPercentageWithoutFraction(regression.rates.rate)} failed on the latest deployment, ${formatPercentageWithoutFraction(regression.rates.earlierRate)} before`,
              `${formatPercentageWithoutFraction(rate)} of ${formatNumber(total.completed)} in the last ${window}`,
            ]
          : [
              `${formatPercentageWithoutFraction(rate)} of ${formatNumber(total.completed)} failed in the last ${window}`,
              ...(regression
                ? ['recent failures on the latest deployment']
                : byDeployment
                  ? [
                      byDeployment.earlierRate === 0
                        ? 'only on the latest deployment'
                        : `${formatPercentageWithoutFraction(byDeployment.rate)} on the latest deployment, ${formatPercentageWithoutFraction(byDeployment.earlierRate)} on earlier ones`,
                    ]
                  : earlierRate !== undefined
                    ? [`${formatPercentageWithoutFraction(earlierRate)} before`]
                    : []),
            ],
        count,
        blocked: 0,
        targets,
        causes,
        since: members
          .map(({ lastFailedAt }) => lastFailedAt)
          .filter((at) => at !== undefined)
          .sort()
          .at(-1),
        link: {
          type: 'invocations',
          status: 'failed',
          filters: [
            {
              type: 'DATE',
              field: 'completed_at',
              operation: 'BETWEEN',
              value: { start: completedSince, end: asOf },
            } as FilterItem,
          ],
        },
      };
    }),
  );
}

function formatWindow({ completedSince, asOf }: Attention) {
  return coversLastHour(completedSince, asOf)
    ? 'hour'
    : formatAge(completedSince, asOf);
}

export function coversLastHour(since: string | undefined, asOf: string) {
  return isOlderThan(since, FULL_WINDOW_MS, asOf);
}

function getOverdueRuns(
  { runningByAge = [] }: AttentionHandler,
  usualRunMs: number | undefined,
  minimumMs: number,
) {
  const overdueAfter =
    usualRunMs === undefined
      ? DAY_MS
      : Math.min(DAY_MS, Math.max(minimumMs, usualRunMs * 2));
  return runningByAge.find(({ olderThanMs }) => olderThanMs >= overdueAfter);
}

function getMissedCompletions(
  {
    completed,
    firstCompletedAt,
    lastCompletedAt,
    usualRunMs,
  }: AttentionHandler,
  silence: number,
) {
  if (completed < MIN_HISTORY || !lastCompletedAt)
    return usualRunMs === undefined ? 0 : MIN_HISTORY;
  const active = Math.max(
    MINUTE_MS,
    Date.parse(lastCompletedAt) -
      Date.parse(firstCompletedAt ?? lastCompletedAt),
  );
  return Math.min(completed, (completed / active) * silence);
}

function isStopped(
  handler: AttentionHandler,
  dueSince: string | undefined,
  { completedSince, asOf }: Attention,
) {
  if (!completedSince) return false;
  const { due, runningByAge, lastCompletedAt, usualRunMs, retainedCompleted } =
    handler;
  const usualSilence = (usualRunMs ?? 0) * 2;
  const silence = lastCompletedAt
    ? (getAge(lastCompletedAt, asOf) ?? 0)
    : Math.max(SILENCE_MS, getAge(completedSince, asOf) ?? 0);
  const hasWaited = (age: number) =>
    isOlderThan(dueSince, Math.max(age, usualSilence), asOf);
  if (
    !lastCompletedAt &&
    coversLastHour(completedSince, asOf) &&
    retainedCompleted >= MIN_HISTORY &&
    due >= 5 &&
    hasWaited(STEADY_WORK_MS)
  )
    return true;
  if (usualRunMs === undefined && runningByAge?.some(({ count }) => count > 0))
    return false;
  const missed = getMissedCompletions(handler, silence);
  const stalled =
    (silence >= usualSilence && hasWaited(SILENCE_MS) ? due : 0) +
    (getOverdueRuns(handler, usualRunMs, SILENCE_MS)?.count ?? 0);
  return (
    silence >= SILENCE_MS &&
    missed >= MIN_HISTORY &&
    stalled >= Math.min(missed, MAX_MISSED_COMPLETIONS) / 2
  );
}

function addStoppedHandlers(
  problems: Problem[],
  attention: Attention,
  waiting: Waiting | undefined,
) {
  const waits = new Map(
    waiting?.services.map(({ service, blocked }) => {
      const free = blocked.filter(({ blockedOn }) => blockedOn === 'unknown');
      return [
        service,
        {
          blocked:
            sum(blocked, ({ invocations }) => invocations) -
            sum(free, ({ invocations }) => invocations),
          oldestDueAt: getOldestDueAt(
            free.map(({ oldestDueAt }) => oldestDueAt),
          ),
        },
      ];
    }),
  );
  const absorbed = new Map<Problem, string[]>();
  const dueOfStopped = new Map<string, number>();
  for (const item of attention.handlers) {
    const wait = waits.get(item.service);
    const handler = {
      ...item,
      due: Math.max(0, item.due - (wait?.blocked ?? 0)),
    };
    const dueSince = waiting ? wait?.oldestDueAt : item.runningSince;
    if (!isStopped(handler, dueSince, attention)) continue;
    const { due, running, lastCompletedAt } = handler;
    const completedBefore = Math.max(
      handler.completed,
      handler.retainedCompleted,
    );
    const title = lastCompletedAt
      ? `No completions for ${formatAge(lastCompletedAt, attention.asOf)}`
      : `No completions in the last ${formatWindow(attention)}`;
    const key = targetKey(handler);
    const cause = problems.find(
      ({ kind, isStale, countIsPartial, targets }) =>
        ['paused', 'backing-off', 'retrying'].includes(kind) &&
        !isStale &&
        targets.some(
          (target) =>
            targetKey(target) === key &&
            (countIsPartial || target.count * 2 >= due + running),
        ),
    );
    if (cause) {
      absorbed.set(cause, [...(absorbed.get(cause) ?? []), title]);
      continue;
    }
    dueOfStopped.set(key, due);
    problems.push({
      id: `stopped ${key}`,
      kind: 'stopped',
      severity: 'high',
      title,
      details: [
        [
          running > 0 && `${formatNumber(running)} running`,
          due > 0 && `${formatNumber(due)} due`,
        ]
          .filter(Boolean)
          .join(', '),
        `${formatNumber(completedBefore)} completed before that`,
      ],
      count: due + running,
      blocked: 0,
      targets: toTargets([{ ...handler, count: due + running }]),
      causes: [],
      since:
        lastCompletedAt ??
        getOldestDueAt([
          item.runningSince,
          handler.due > 0 ? dueSince : undefined,
        ]),
      link: {
        type: 'invocations',
        status: ['running', 'new', 'ready', 'yielded', 'backing-off'],
      },
    });
  }
  for (const [cause, titles] of absorbed) {
    const [title = ''] = titles;
    cause.severity = 'high';
    addDetail(
      cause.details,
      cause.targets.length === 1
        ? title.charAt(0).toLowerCase() + title.slice(1)
        : `${plural(titles.length, 'handler')} stopped completing`,
    );
  }
  return dueOfStopped;
}

function getDeploymentProblems(attention: Attention): Problem[] {
  const pinned = attention.deployments
    .filter(({ isRegistered }) => !isRegistered)
    .map(({ byStatus, ...deployment }) => {
      const live = Object.entries(byStatus).filter(
        ([status]) => !FINISHED_STATUSES.has(status),
      );
      return { ...deployment, live, count: sum(live, ([, count]) => count) };
    })
    .filter(({ count }) => count > 0);
  return [...groupBy(pinned, ({ id }) => id)].map(([id, members]): Problem => {
    const statuses = new Map<string, number>();
    for (const [status, count] of members.flatMap(({ live }) => live))
      statuses.set(status, (statuses.get(status) ?? 0) + count);
    return {
      id: `deployment ${id}`,
      kind: 'deployment',
      severity: 'medium',
      title: 'Pinned to an unregistered deployment',
      details: [
        id,
        [...statuses]
          .map(
            ([status, count]) =>
              `${formatNumber(count)} ${status.replace('-', ' ')}`,
          )
          .join(', '),
      ],
      count: sum(members, ({ count }) => count),
      blocked: 0,
      targets: toTargets(members),
      causes: [],
      link: { type: 'deployment', id },
    };
  });
}

type ServiceWait = Wait & { service: string };

function isOlderThan(at: string | undefined, age: number, asOf: string) {
  return (getAge(at, asOf) ?? 0) >= age;
}

function addHeldKeys(
  problems: Problem[],
  waits: ServiceWait[],
  { asOf, holdersIsUnavailable }: Waiting,
  latestDeployments: ProblemSources['latestDeployments'],
) {
  const byHolder = groupBy(waits, ({ service, holder }) =>
    JSON.stringify(
      holder
        ? [holder.service, holder.handler ?? null, holder.status]
        : [service],
    ),
  );
  for (const [key, members] of byHolder) {
    const [first] = members;
    if (!first) continue;
    const { holder } = first;
    const target = holder ?? { service: first.service };
    const due = sum(members, ({ invocations }) => invocations);
    const cause =
      holder &&
      problems.find(
        ({ kind, targets }) =>
          kind === holder.status &&
          targets.some((item) => targetKey(item) === targetKey(holder)),
      );
    if (cause) {
      cause.severity = 'high';
      cause.isStale = false;
      cause.blocked += due;
      const lockName = first.example?.lockName;
      cause.details.unshift(
        `Holds ${members.length === 1 && lockName ? lockName : plural(members.length, 'key')}, ${formatNumber(due)} waiting`,
      );
      continue;
    }
    const isHeld = (wait: ServiceWait) =>
      holder?.status === 'paused' ||
      (isOlderThan(wait.oldestDueAt, LONG_WAIT_MS, asOf) &&
        isOlderThan(wait.holder?.acquiredAt, LONG_WAIT_MS, asOf));
    const held = members.filter(isHeld);
    const busy = members.filter(
      (wait) =>
        !isHeld(wait) && isOlderThan(wait.oldestDueAt, LONG_WAIT_MS, asOf),
    );
    for (const [keys, isBlocked] of [
      [held, true],
      [busy, false],
    ] as const) {
      const largest = keys.toSorted(
        (a, b) =>
          b.invocations - a.invocations ||
          (a.example?.lockName ?? '').localeCompare(b.example?.lockName ?? ''),
      )[0];
      if (!largest) continue;
      const count = sum(keys, ({ invocations }) => invocations);
      const name = largest.example?.lockName ?? largest.service;
      const isSingle = keys.length === 1;
      problems.push({
        id: `key ${key} ${isBlocked}`,
        kind: 'key',
        severity:
          holder?.status === 'paused'
            ? 'high'
            : isBlocked || (!holder && holdersIsUnavailable)
              ? 'medium'
              : 'low',
        title: isSingle
          ? isBlocked
            ? `${name} is held by one ${holder?.status ?? ''} invocation`
            : `Long queue for ${name}`
          : isBlocked
            ? `${formatNumber(keys.length)} keys are held by ${holder?.status ?? ''} invocations`
            : `Long queues for ${formatNumber(keys.length)} keys`,
        details: [
          ...(isSingle
            ? []
            : [`${formatNumber(largest.invocations)} waiting for ${name}`]),
          ...(isBlocked && holder?.status !== 'paused'
            ? [
                `${isSingle ? 'Held' : 'held'} for ${formatAge(getOldestDueAt(keys.map((wait) => wait.holder?.acquiredAt)), asOf)}`,
              ]
            : isBlocked || !holder
              ? []
              : [`${isSingle ? 'The' : 'the'} queue is moving`]),
        ],
        count,
        blocked: 0,
        targets: [{ ...toTargets([{ ...target, count }])[0]!, count }],
        causes: [],
        since: getOldestDueAt(keys.map(({ oldestDueAt }) => oldestDueAt)),
        link:
          isSingle && isBlocked && largest.holder
            ? { type: 'invocation', id: largest.holder.id }
            : isSingle && largest.queueId
              ? { type: 'queue', id: largest.queueId }
              : latestDeployments && !latestDeployments.has(target.service)
                ? {
                    type: 'invocations',
                    status:
                      isBlocked && holder ? holder.status : INBOX_STATUSES,
                    anyHandler: !isBlocked,
                  }
                : {
                    type: 'objects',
                    status: isBlocked ? holder?.status : undefined,
                  },
      });
    }
  }
}

function addCapacityWaits(
  problems: Problem[],
  waits: ServiceWait[],
  { asOf }: Waiting,
  attention: Attention | undefined,
) {
  const running = attention?.handlers ?? [];
  const total = sum(running, (handler) => handler.running);
  for (const [resource, members] of groupBy(
    waits,
    ({ blockedOn }) => blockedOn,
  )) {
    const oldest = getOldestDueAt(
      members.map(({ oldestDueAt }) => oldestDueAt),
    );
    if (!isOlderThan(oldest, CAPACITY_WAIT_MS, asOf)) continue;
    const count = sum(members, ({ invocations }) => invocations);
    const byService = [...groupBy(members, ({ service }) => service)].map(
      ([service, items]) => ({
        service,
        count: sum(items, ({ invocations }) => invocations),
      }),
    );
    const usesSlots = resource === 'invoker-concurrency';
    const retries = usesSlots ? (attention?.retryingWithoutBackoff ?? 0) : 0;
    const fillsSlots = retries > 0 && retries * 2 >= total;
    const byRetries = problems
      .filter(({ kind }) => kind === 'retrying')
      .sort((a, b) => b.count - a.count);
    const [retrying] = byRetries;
    const share =
      (retrying?.count ?? 0) /
      Math.max(
        1,
        sum(byRetries, (row) => row.count),
      );
    if (retrying && fillsSlots && share * retries * 2 >= total) {
      retrying.severity = 'high';
      retrying.blocked += count;
      retrying.details.unshift(
        `${formatNumber(count)} waiting for a free slot in ${plural(byService.length, 'service')}`,
      );
      continue;
    }
    const busiest = running.toSorted((a, b) => b.running - a.running)[0];
    problems.push({
      id: `capacity ${resource}`,
      kind: 'capacity',
      severity: 'high',
      title: usesSlots
        ? 'No free concurrency slots'
        : `Waiting for ${getVqueueGateLabel(resource)}`,
      details: fillsSlots
        ? [
            `${formatNumber(retries)} of ${formatNumber(total)} running retry without backing off`,
          ]
        : usesSlots && busiest && total
          ? [
              `${[busiest.service, busiest.handler].filter(Boolean).join('/')} has ${formatNumber(busiest.running)} of ${formatNumber(total)} running`,
            ]
          : [],
      count,
      blocked: 0,
      targets: toTargets(byService),
      causes: [],
      since: oldest,
      link: { type: 'invocations', status: INBOX_STATUSES },
    });
  }
}

function equalsFilter(field: string, value: string | undefined): FilterItem {
  return value === undefined
    ? { type: 'STRING', field, operation: 'IS NULL' }
    : { type: 'STRING', field, operation: 'EQUALS', value };
}

function addQueueWaits(
  problems: Problem[],
  waits: ServiceWait[],
  { asOf }: Waiting,
  kind: 'limit' | 'waiting',
) {
  const groups = groupBy(waits, ({ service, example, scope }) =>
    kind === 'limit'
      ? JSON.stringify([
          example?.blockedRule,
          example?.scope ?? scope,
          example?.limitKey,
        ])
      : service,
  );
  for (const [key, members] of groups) {
    const oldest = getOldestDueAt(
      members.map(({ oldestDueAt }) => oldestDueAt),
    );
    const [first] = members;
    if (!first || !isOlderThan(oldest, LONG_WAIT_MS, asOf)) continue;
    const count = sum(members, ({ invocations }) => invocations);
    const { example, scope } = first;
    const limitScope = example?.scope ?? scope;
    problems.push({
      id: `${kind} ${key}`,
      kind,
      severity: kind === 'limit' ? 'low' : 'medium',
      title:
        kind === 'limit'
          ? `Waiting for ${getVqueueGateLabel(first.blockedOn)} ${example?.blockedRule ?? ''}`.trim()
          : 'Due, but not started',
      details:
        kind === 'limit'
          ? [
              ...(limitScope ? [`Scope ${limitScope}`] : []),
              ...(example?.limitKey
                ? [`${limitScope ? 'limit' : 'Limit'} key ${example.limitKey}`]
                : []),
            ]
          : ['The scheduler gives no reason'],
      count,
      blocked: 0,
      targets: toTargets(
        [...groupBy(members, ({ service }) => service)].map(
          ([service, items]) => ({
            service,
            count: sum(items, ({ invocations }) => invocations),
          }),
        ),
      ),
      causes: [],
      since: oldest,
      link:
        members.length === 1 && first.queueId
          ? { type: 'queue', id: first.queueId }
          : {
              type: 'invocations',
              status: INBOX_STATUSES,
              filters:
                kind === 'limit' && limitScope
                  ? [
                      equalsFilter('scope', limitScope),
                      equalsFilter('limit_key', example?.limitKey),
                    ]
                  : [],
            },
    });
  }
}

function addWaits(
  problems: Problem[],
  waiting: Waiting,
  { attention, latestDeployments }: ProblemSources,
  dueOfStopped: ReadonlyMap<string, number>,
) {
  const waits = waiting.services.flatMap(({ service, blocked }) =>
    blocked.map((wait): ServiceWait => ({ ...wait, service })),
  );
  const isLimit = ({ blockedOn }: Wait) =>
    blockedOn === 'limit-key-concurrency';
  addHeldKeys(
    problems,
    waits.filter(({ blockedOn }) => blockedOn === 'lock'),
    waiting,
    latestDeployments,
  );
  addCapacityWaits(
    problems,
    waits.filter(
      (wait) => !['lock', 'unknown'].includes(wait.blockedOn) && !isLimit(wait),
    ),
    waiting,
    attention,
  );
  addQueueWaits(problems, waits.filter(isLimit), waiting, 'limit');
  const isExplained = ({ service, invocations }: ServiceWait) =>
    sum(attention?.handlers ?? [], (handler) =>
      handler.service === service
        ? (dueOfStopped.get(targetKey(handler)) ?? 0)
        : 0,
    ) >=
    invocations * NEARLY_ALL;
  if (!waiting.blockedIsUnavailable && !waiting.blockedIsPartial)
    addQueueWaits(
      problems,
      waits.filter(
        (wait) => wait.blockedOn === 'unknown' && !isExplained(wait),
      ),
      waiting,
      'waiting',
    );
}

function getLongRunningProblems(
  attention: Attention,
  problems: Problem[],
): Problem[] {
  const isExplained = (handler: AttentionHandler, count: number) =>
    problems.some(
      ({ kind, countIsPartial, targets }) =>
        (kind === 'retrying' || kind === 'stopped') &&
        targets.some(
          (target) =>
            targetKey(target) === targetKey(handler) &&
            (countIsPartial || target.count * 2 >= count),
        ),
    );
  return attention.handlers.flatMap((handler): Problem[] => {
    const overdue = getOverdueRuns(
      handler,
      handler.longestRunMs,
      STEADY_WORK_MS,
    );
    if (!overdue?.count || isExplained(handler, overdue.count)) return [];
    const { olderThanMs, count } = overdue;
    return [
      {
        id: `running-long ${targetKey(handler)}`,
        kind: 'running-long',
        severity: 'medium',
        title: `Running for ${formatDurations(getDuration(olderThanMs))} or more`,
        details: [
          `${formatNumber(count)} of ${formatNumber(handler.running)} running`,
          ...(handler.completed > 0
            ? [
                `${formatNumber(handler.completed)} others completed in the last ${formatWindow(attention)}`,
              ]
            : []),
        ],
        count,
        blocked: 0,
        targets: toTargets([{ ...handler, count }]),
        causes: [],
        since: handler.runningSince,
        link: {
          type: 'invocations',
          status: 'running',
          sortField: 'transitioned_at',
        },
      },
    ];
  });
}

function compareProblems(a: Problem, b: Problem) {
  const size = ({ count, blocked }: Problem) =>
    Math.floor(magnitude(count + blocked) / 2);
  return (
    SEVERITIES[a.severity] - SEVERITIES[b.severity] ||
    Number(a.isStale ?? false) - Number(b.isStale ?? false) ||
    size(b) - size(a) ||
    KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
    a.id.localeCompare(b.id)
  );
}

export function getProblems(sources: ProblemSources): Problem[] {
  const { attention, waiting } = sources;
  const problems: Problem[] = [];
  if (attention) {
    problems.push(
      ...(['paused', 'backing-off', 'retrying'] as const).flatMap((kind) =>
        getFailingProblems(kind, sources, attention),
      ),
      ...getCompletionProblems(sources, attention),
      ...getDeploymentProblems(attention),
    );
  }
  const dueOfStopped = attention
    ? addStoppedHandlers(problems, attention, waiting)
    : new Map<string, number>();
  if (waiting) addWaits(problems, waiting, sources, dueOfStopped);
  if (attention) problems.push(...getLongRunningProblems(attention, problems));
  return problems.sort(compareProblems);
}

export function getVisibleProblems(problems: Problem[], limit: number) {
  return problems.length <= MAX_ROWS ? problems : problems.slice(0, limit);
}

export function getProblemHref(
  { link, targets }: Problem,
  baseUrl: string,
  existingParams?: URLSearchParams,
) {
  if (link.type === 'invocation')
    return `${baseUrl}/invocations/${encodeURIComponent(link.id)}`;
  if (link.type === 'queue')
    return `${baseUrl}/flow-control/vqueues/${encodeURIComponent(link.id)}`;
  if (link.type === 'deployment')
    return toDeploymentInvocationsHref(baseUrl, link.id, {
      existingParams,
      notCompletedOnly: true,
    });
  const services = [...new Set(targets.map(({ service }) => service))].sort();
  if (link.type === 'objects') {
    const params = new URLSearchParams({
      service: services[0] ?? '',
      ...(link.status && {
        filter_status: INBOX_STATUSES.includes(link.status)
          ? 'queued'
          : link.status,
      }),
      sort_field: 'inbox',
      sort_order: 'DESC',
    });
    return `${baseUrl}/virtual-objects?${params.toString()}`;
  }
  const handlers = [...new Set(targets.map(({ handler }) => handler))].sort();
  const filters: FilterItem[] = [
    {
      type: 'STRING_LIST',
      field: 'target_service_name',
      operation: 'IN',
      value: services,
    },
  ];
  const named = handlers.filter((handler) => handler !== undefined);
  if (!link.anyHandler && named.length > 0 && named.length === handlers.length)
    filters.push({
      type: 'STRING_LIST',
      field: 'target_handler_name',
      operation: 'IN',
      value: named,
    });
  filters.push(...(link.filters ?? []));
  return toServiceStatusInvocationsHref(
    baseUrl,
    services[0] ?? '',
    link.status,
    {
      existingParams,
      expandFailed: false,
      filters,
      ...(link.sortField && {
        sort: { field: link.sortField, order: 'ASC' as const },
      }),
    },
  );
}

export function getProblemIssues(problems: Problem[], baseUrl: string) {
  const issues = new Map<string, ServiceIssue[]>();
  for (const problem of problems) {
    if (problem.severity === 'low') continue;
    const status = ISSUE_STATUS[problem.kind];
    const issue: ServiceIssue = {
      kind: 'problem',
      severity: problem.severity === 'high' ? 'high' : 'low',
      label: status ? `${status}: ${problem.title}` : problem.title,
      href: getProblemHref(problem, baseUrl),
    };
    for (const service of new Set(
      problem.targets.map((target) => target.service),
    ))
      issues.set(service, [...(issues.get(service) ?? []), issue]);
  }
  return issues;
}
