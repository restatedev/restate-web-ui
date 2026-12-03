import type { components } from '@restate/data-access-admin-api-spec';
import { getWaitingReason, type WaitingService } from './waitingTimes';

type AttentionGroup = components['schemas']['AttentionInvocationsGroupV2'];

export const LONG_WAIT_MS = 5 * 60_000;

export type AttentionItem = {
  kind: 'paused' | 'retrying' | 'waiting';
  service: string;
  handler?: string;
  count: number;
  error?: AttentionGroup['error'];
  oldestDueAt?: string;
  reason?: string;
};

const KIND_ORDER: Record<AttentionItem['kind'], number> = {
  paused: 0,
  retrying: 1,
  waiting: 2,
};

function getLongWaits(
  waitingServices: WaitingService[],
  asOf: string | undefined,
): AttentionItem[] {
  const asOfTime = asOf ? Date.parse(asOf) : NaN;
  return waitingServices.flatMap((service) => {
    const waited = service.oldestDueAt
      ? asOfTime - Date.parse(service.oldestDueAt)
      : NaN;
    if (!(waited >= LONG_WAIT_MS)) return [];
    const reason = getWaitingReason(service.blocked);
    return [
      {
        kind: 'waiting',
        service: service.service,
        count: service.due,
        oldestDueAt: service.oldestDueAt,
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
  return [...groups, ...getLongWaits(waitingServices, asOf)].toSorted(
    (a, b) =>
      b.count - a.count ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.service.localeCompare(b.service) ||
      (a.handler ?? '').localeCompare(b.handler ?? ''),
  );
}
