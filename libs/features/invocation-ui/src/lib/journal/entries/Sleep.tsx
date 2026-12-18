import { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { EntryProps } from './types';
import {
  useDurationSinceLastSnapshot,
  useSnapshotTime,
} from '@restate/util-snapshot-time';
import { formatDurations } from '@restate/util-intl';
import { DateTooltip } from '@restate/ui-tooltip';
import { EntryExpression } from './EntryExpression';
import { isEntryCompletionAmbiguous } from './isEntryCompletionAmbiguous';

const WAKE_UP_GRACE_MS = 10_000;

type SleepEntry = Extract<
  JournalEntryV2,
  { type?: 'Sleep'; category?: 'command' }
>;

type WakeUpState =
  | { kind: 'woke'; at?: string }
  | { kind: 'didNotWake'; at?: string }
  | { kind: 'upcoming'; at: string }
  | { kind: 'now'; at: string }
  | { kind: 'overdue'; at: string };

function getWakeUpState(
  entry: SleepEntry,
  invocation: EntryProps<SleepEntry>['invocation'],
  snapshot: number,
): WakeUpState | undefined {
  if (!entry.isPending) {
    return entry.resultType === 'failure'
      ? { kind: 'didNotWake', at: entry.wakeupAt }
      : { kind: 'woke', at: entry.end ?? entry.wakeupAt };
  }
  const { isAmbiguous, mode } = isEntryCompletionAmbiguous(entry, invocation);
  if (isAmbiguous && mode !== 'paused') {
    return { kind: 'didNotWake', at: entry.wakeupAt };
  }
  if (!entry.wakeupAt) {
    return undefined;
  }
  const lateBy = snapshot - new Date(entry.wakeupAt).getTime();
  if (Number.isNaN(lateBy)) {
    return undefined;
  }
  if (lateBy < 0) {
    return { kind: 'upcoming', at: entry.wakeupAt };
  }
  if (lateBy <= WAKE_UP_GRACE_MS) {
    return { kind: 'now', at: entry.wakeupAt };
  }
  return { kind: 'overdue', at: entry.wakeupAt };
}

export function Sleep({ entry, invocation }: EntryProps<SleepEntry>) {
  const durationSinceLastSnapshot = useDurationSinceLastSnapshot();
  const snapshot = useSnapshotTime();
  const state = getWakeUpState(entry, invocation, snapshot);

  return (
    <EntryExpression
      entry={entry}
      invocation={invocation}
      inputParams={[
        {
          paramName: 'name',
          title: 'Name',
          placeholderLabel: 'name',
          shouldStringified: true,
        },
      ]}
      output={
        state && (
          <div className="inline-flex min-w-0 items-center truncate font-sans text-xs">
            <WakeUpLabel
              state={state}
              duration={
                state.at
                  ? formatDurations(durationSinceLastSnapshot(state.at))
                  : undefined
              }
            />
          </div>
        )
      }
    />
  );
}

const LABELS: Record<
  WakeUpState['kind'],
  { label: string; withDuration: boolean; suffix?: string; tooltip: string }
> = {
  woke: {
    label: 'Woke up',
    withDuration: true,
    suffix: 'ago',
    tooltip: 'Woke up from sleep at',
  },
  didNotWake: {
    label: "Didn't wake up",
    withDuration: false,
    tooltip: 'Was due to wake up at',
  },
  upcoming: {
    label: 'Wakes up in',
    withDuration: true,
    tooltip: 'Wakes up from sleep at',
  },
  now: {
    label: 'Wakes up now',
    withDuration: false,
    tooltip: 'Wakes up from sleep at',
  },
  overdue: {
    label: 'Should have woken up',
    withDuration: true,
    suffix: 'ago',
    tooltip: 'Was due to wake up at',
  },
};

function WakeUpLabel({
  state,
  duration,
}: {
  state: WakeUpState;
  duration?: string;
}) {
  const { label, withDuration, suffix, tooltip } = LABELS[state.kind];
  if (!state.at) {
    return (
      <span className="min-w-0 truncate font-normal text-muted">{label}</span>
    );
  }
  const date = new Date(state.at);
  if (!withDuration || !duration) {
    return (
      <DateTooltip date={date} title={tooltip}>
        <span className="font-normal text-muted">{label}</span>
      </DateTooltip>
    );
  }

  return (
    <>
      <span className="mr-[0.5ch] min-w-0 truncate font-normal text-muted">
        {label}
      </span>
      <DateTooltip date={date} title={tooltip}>
        {duration}
      </DateTooltip>
      {suffix && (
        <span className="ml-[0.5ch] font-normal text-muted">{suffix}</span>
      )}
    </>
  );
}
