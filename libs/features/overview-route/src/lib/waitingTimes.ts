import type { components } from '@restate/data-access-admin-api-spec';
import { getVqueueGateLabel } from '@restate/features-vqueue-ui';
import { formatDurations } from '@restate/util-intl';
import { getDuration } from '@restate/util-snapshot-time';

export type WaitingService =
  components['schemas']['WaitingInvocationsServiceV2'];
type WaitingBlocked = components['schemas']['WaitingInvocationsBlockedV2'];

const SECOND = 1000;

export function getWaitingReason(blocked: WaitingBlocked[]) {
  const [top, ...rest] = blocked;
  if (!top) return undefined;
  const rule =
    top.example?.resource === 'limit-key-concurrency'
      ? top.example.blockedRule
      : undefined;
  const label = rule
    ? `${getVqueueGateLabel(top.blockedOn)} ${rule}`
    : getVqueueGateLabel(top.blockedOn);
  return rest.length > 0
    ? `Held by ${label} and ${rest.length} more`
    : `Held by ${label}`;
}

export function formatOldestWait(
  oldestDueAt: string | undefined,
  asOf: string | undefined,
) {
  if (!oldestDueAt || !asOf) return undefined;
  const waited = Date.parse(asOf) - Date.parse(oldestDueAt);
  if (!Number.isFinite(waited)) return undefined;
  if (waited < SECOND) return '<1s';
  return formatDurations(getDuration(Math.floor(waited / SECOND) * SECOND));
}

export function sortWaitingServices(services: WaitingService[]) {
  return services.toSorted(
    (a, b) =>
      (a.oldestDueAt ? Date.parse(a.oldestDueAt) : Infinity) -
        (b.oldestDueAt ? Date.parse(b.oldestDueAt) : Infinity) ||
      b.due - a.due ||
      a.service.localeCompare(b.service),
  );
}

export function getOldestDueAt(oldestDueAts: (string | undefined)[]) {
  return oldestDueAts
    .filter((value): value is string => Boolean(value))
    .reduce<string | undefined>(
      (oldest, value) =>
        oldest === undefined || Date.parse(value) < Date.parse(oldest)
          ? value
          : oldest,
      undefined,
    );
}
