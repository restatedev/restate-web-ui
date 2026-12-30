import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import type { TimelineWarp } from '@restate/features-invocation-ui';

const PLANNED_TYPES = new Set(['Retrying', 'Scheduled']);

export function getLastEntryTime(
  rows: { entry?: JournalEntryV2 }[],
  { withPlanned }: { withPlanned: boolean },
) {
  return rows.reduce((last, { entry }) => {
    if (!withPlanned && PLANNED_TYPES.has(String(entry?.type))) {
      return last;
    }
    const time = entry?.end ?? entry?.start;
    return Math.max(last, time ? new Date(time).getTime() : -1);
  }, -Infinity);
}

// Folds are sized for a timeline that ends at now. A next retry minutes away
// would squeeze them, so it is drawn only when its wait is unfolded.
export function showsPlannedTime({ gaps }: TimelineWarp, isFolding: boolean) {
  const lastGap = gaps.at(-1);
  return (
    !isFolding || !lastGap || Boolean(lastGap.isOpen && lastGap.isExpanded)
  );
}
