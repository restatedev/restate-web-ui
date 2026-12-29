import { formatDurations } from '@restate/util-intl';
import { getDuration } from '@restate/util-snapshot-time';
import { formatIdleDuration } from './formatIdleDuration';

export type Tick = { key: string; time: number };
export type TickFold = { timelineStart: number; timelineEnd: number };

export function formatTickOffset(offsetMs: number, intervalMs: number) {
  const rounded = Math.round(offsetMs);
  if (intervalMs >= 1000 || rounded < 60_000) {
    return formatDurations(getDuration(rounded));
  }
  const wholeMinutes = Math.floor(rounded / 60_000) * 60_000;
  const decimals = intervalMs >= 100 ? 1 : intervalMs >= 10 ? 2 : 3;
  const seconds = ((rounded - wholeMinutes) / 1000).toFixed(decimals);
  return `${formatDurations(getDuration(wholeMinutes))} ${seconds}s`;
}

export function getTickLabels({
  ticks,
  folds,
  intervalMs,
  toOffset,
  isFree,
}: {
  ticks: Tick[];
  folds: TickFold[];
  intervalMs: number;
  toOffset: (time: number) => number;
  isFree: (time: number, text: string) => boolean;
}) {
  const labels = new Map<string, string>();
  let previousText: string | undefined;
  for (const { key, time } of ticks) {
    const fold = folds.findLast(({ timelineStart }) => timelineStart <= time);
    if (fold && time <= fold.timelineEnd) {
      continue;
    }
    const offset = toOffset(time);
    const text = `+${fold ? formatIdleDuration(offset) : formatTickOffset(offset, intervalMs)}`;
    if (text === previousText || !isFree(time, text)) {
      continue;
    }
    labels.set(key, text);
    previousText = text;
  }
  return labels;
}
