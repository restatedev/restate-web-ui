import type { components } from '@restate/data-access-admin-api-spec';
import { getWaitingReason, type WaitingService } from './waitingTimes';

type AttentionGroup = components['schemas']['AttentionInvocationsGroupV2'];
type WaitingHolder = components['schemas']['WaitingInvocationsHolderV2'];

export const LONG_WAIT_MS = 5 * 60_000;

export type AttentionKind = AttentionGroup['kind'] | 'blocking' | 'waiting';

export type AttentionSection = 'blocking' | 'stuck' | 'failing' | 'recovering';

export type AttentionItem = Omit<AttentionGroup, 'kind'> & {
  kind: AttentionKind;
  reason?: string;
  holderStatuses?: string[];
};

export const SECTIONS: AttentionSection[] = [
  'blocking',
  'stuck',
  'failing',
  'recovering',
];

export const KIND_SECTION: Record<AttentionKind, AttentionSection> = {
  blocking: 'blocking',
  paused: 'stuck',
  'removed-deployment': 'stuck',
  failed: 'failing',
  waiting: 'recovering',
  'retrying-running': 'recovering',
  retrying: 'recovering',
  'running-long': 'recovering',
};

const STATUS_LABELS: Record<string, string> = {
  'backing-off': 'backing-off',
  paused: 'paused',
  running: 'running',
  suspended: 'suspended',
};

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

function getBlockingItems(
  waitingServices: WaitingService[],
  asOfTime: number,
): AttentionItem[] {
  return waitingServices.flatMap((service): AttentionItem[] => {
    const holders = (service.holders ?? []).filter((holder) =>
      holder.oldestAcquiredAt
        ? waitedAtLeast(holder.oldestAcquiredAt, asOfTime, LONG_WAIT_MS)
        : waitedAtLeast(service.oldestDueAt, asOfTime, LONG_WAIT_MS),
    );
    const [top] = holders;
    if (!top) return [];
    const handlers = new Set(
      holders.map((holder) => `${holder.service}\x00${holder.handler ?? ''}`),
    );
    const count = holders.reduce(
      (total, holder) => total + holder.invocations,
      0,
    );
    return [
      {
        kind: 'blocking',
        service: top.service,
        ...(handlers.size === 1 && top.handler && { handler: top.handler }),
        count,
        ...getWaitTimes(service, count),
        reason: describeHolders(holders),
        holderStatuses: [...new Set(holders.map((holder) => holder.status))],
      },
    ];
  });
}

function getLimitWaitItems(
  waitingServices: WaitingService[],
  asOfTime: number,
): AttentionItem[] {
  return waitingServices.flatMap((service): AttentionItem[] => {
    const limits = service.blocked.filter(
      ({ blockedOn }) => blockedOn !== 'lock',
    );
    if (limits.length === 0) return [];
    if (!waitedAtLeast(service.oldestDueAt, asOfTime, LONG_WAIT_MS)) return [];
    const reason = getWaitingReason(limits);
    const count = limits.reduce(
      (total, { invocations }) => total + invocations,
      0,
    );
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

export function getAttentionItems(
  groups: AttentionGroup[],
  waitingServices: WaitingService[],
  asOf: string | undefined,
): AttentionItem[] {
  const asOfTime = asOf ? Date.parse(asOf) : NaN;
  return [
    ...getBlockingItems(waitingServices, asOfTime),
    ...groups,
    ...getLimitWaitItems(waitingServices, asOfTime),
  ]
    .filter((item) => item.count > 0)
    .toSorted(
      (a, b) =>
        SECTIONS.indexOf(KIND_SECTION[a.kind]) -
          SECTIONS.indexOf(KIND_SECTION[b.kind]) ||
        (b.recent ?? 0) - (a.recent ?? 0) ||
        b.count - a.count ||
        a.service.localeCompare(b.service) ||
        (a.handler ?? '').localeCompare(b.handler ?? ''),
    );
}

export const ROWS_PER_SECTION = 2;

export function getCollapsedItems(
  items: AttentionItem[],
  rowsPerSection = ROWS_PER_SECTION,
) {
  const shown = new Map<AttentionSection, number>();
  return items.filter((item) => {
    const section = KIND_SECTION[item.kind];
    const count = shown.get(section) ?? 0;
    shown.set(section, count + 1);
    return count < rowsPerSection;
  });
}
