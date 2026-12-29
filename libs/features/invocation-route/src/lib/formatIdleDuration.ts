import { formatDurations } from '@restate/util-intl';
import { getDuration } from '@restate/util-snapshot-time';

export function formatIdleDuration(durationMs: number) {
  const step =
    durationMs >= 36_000_000
      ? 3_600_000
      : durationMs >= 3_600_000
        ? 60_000
        : durationMs >= 10_000
          ? 1_000
          : 100;
  const round = step === 3_600_000 ? Math.floor : Math.round;
  return formatDurations(
    getDuration(Math.max(step, round(durationMs / step) * step)),
  );
}
