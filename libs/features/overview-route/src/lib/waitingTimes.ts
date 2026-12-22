import type { components } from '@restate/data-access-admin-api-spec';
import { formatDurations } from '@restate/util-intl';
import { getDuration } from '@restate/util-snapshot-time';

export type WaitingService =
  components['schemas']['WaitingInvocationsServiceV2'];

const SECOND = 1000;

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
