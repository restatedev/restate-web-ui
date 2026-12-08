import { useState, type CSSProperties } from 'react';
import { STATUS_LABELS } from '@restate/features-status-chart';
import { tv } from '@restate/util-styles';
import {
  formatCount,
  isTerminalStatus,
  toggleValues,
  type PopulationEntry,
} from './model';
import {
  RailCheckRow,
  RailCount,
  RailNewCount,
  type RailCountTone,
} from './RailList';
import {
  countTone,
  isProblemStatus,
  splitStatusGroups,
  StatusBullet,
  statusesToReveal,
  withoutLoneHiddenStatuses,
} from './statusGroups';

const LINE_X = 13;
const CHILD_X = 17;

const styles = tv({
  slots: {
    root: 'flex flex-col gap-px transition-opacity',
    item: 'relative flex flex-col gap-px',
    branch:
      'relative isolate flex flex-col gap-px pl-(--child-x) before:pointer-events-none before:absolute before:inset-y-0 before:left-(--line-x) before:-z-10 before:border-l before:border-tint-subtle',
  },
  variants: {
    isRefreshing: { true: { root: 'opacity-60' } },
  },
});

function withHint(entry: PopulationEntry): PopulationEntry {
  if (entry.hint || entry.statuses.length < 2) return entry;
  return {
    ...entry,
    hint: `${entry.label ?? entry.name}. These filters can’t tell them apart.`,
  };
}

function useRevealedStatuses(
  byStatus: PopulationEntry[],
  selected: Set<string> | undefined,
) {
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const due = statusesToReveal(byStatus, selected, revealed);
  if (due.length === 0) return revealed;
  const next = new Set([...revealed, ...due]);
  setRevealed(next);
  return next;
}

const NO_STATUSES: ReadonlySet<string> = new Set();
const NO_NEW_COUNTS: ReadonlyMap<string, number> = new Map();

export function StatusTree({
  byStatus,
  byStage = [],
  newByStatus = NO_NEW_COUNTS,
  pendingStatuses = NO_STATUSES,
  unavailableStatuses = NO_STATUSES,
  selected,
  isLoading,
  isRefreshing,
  onChange,
}: {
  byStatus: PopulationEntry[];
  byStage?: PopulationEntry[];
  newByStatus?: ReadonlyMap<string, number>;
  pendingStatuses?: ReadonlySet<string>;
  unavailableStatuses?: ReadonlySet<string>;
  selected?: Set<string>;
  isLoading: boolean;
  isRefreshing?: boolean;
  onChange: (statuses: string[] | undefined) => void;
}) {
  const revealed = useRevealedStatuses(byStatus, selected);
  const groups = splitStatusGroups(byStatus, revealed);
  const known = new Set(groups.flatMap((group) => group.statuses));
  const rootStyle = {
    '--line-x': `${LINE_X}px`,
    '--child-x': `${CHILD_X}px`,
  } as CSSProperties;
  const s = styles({ isRefreshing });

  const isPending = (entry: PopulationEntry) =>
    isLoading || entry.statuses.some((status) => pendingStatuses.has(status));
  const isUnavailable = (entry: PopulationEntry) =>
    entry.statuses.some((status) => unavailableStatuses.has(status));
  const count = (
    value: number,
    tone: RailCountTone,
    entries: PopulationEntry[],
    isUnknown?: boolean,
  ) => {
    const isCountPending = entries.some(isPending);
    if (!isCountPending && (isUnknown || entries.some(isUnavailable))) {
      return <RailCount value="–" tone="empty" />;
    }
    return (
      <RailCount
        value={formatCount(value)}
        tone={value === 0 ? 'empty' : tone}
        isLoading={isCountPending}
      />
    );
  };
  const stageTotal = (isTerminal: boolean) => {
    const stages = byStage.filter(
      ({ name }) => isTerminalStatus(name) === isTerminal,
    );
    if (isLoading || stages.length === 0) return undefined;
    return stages.reduce((sum, stage) => sum + stage.count, 0);
  };
  const isChecked = (statuses: string[]) =>
    statuses.every((status) => selected?.has(status));
  const isTouched = (statuses: string[]) =>
    statuses.some((status) => selected?.has(status));
  const toggle = (statuses: string[], isOn: boolean) =>
    onChange(
      withoutLoneHiddenStatuses(
        toggleValues(selected, statuses, isOn, known),
        groups,
      ),
    );

  const statusRow = (entry: PopulationEntry) => {
    const newCount =
      isProblemStatus(entry.name) && !isPending(entry)
        ? newByStatus.get(entry.name)
        : undefined;
    const isEmpty =
      !isPending(entry) &&
      !entry.isUnknown &&
      !isUnavailable(entry) &&
      entry.count === 0;
    return (
      <RailCheckRow
        key={entry.name}
        label={
          <>
            {entry.label ?? STATUS_LABELS[entry.name] ?? entry.name}
            {newCount !== undefined && <RailNewCount count={newCount} />}
          </>
        }
        title={entry.hint}
        count={count(
          entry.count,
          countTone(entry.name, entry.count),
          [entry],
          entry.isUnknown,
        )}
        leading={<StatusBullet name={entry.name} isEmpty={isEmpty} />}
        isSelected={isChecked(entry.statuses)}
        isIndeterminate={
          !isChecked(entry.statuses) && isTouched(entry.statuses)
        }
        isEmpty={isEmpty}
        onChange={(isOn) => toggle(entry.statuses, isOn)}
      />
    );
  };

  return (
    <div
      className={s.root()}
      style={rootStyle}
      aria-busy={isRefreshing || undefined}
    >
      {groups.map((group) => {
        const entries = group.entries.map(withHint);
        const isPartlyKnown = entries.some(
          (entry) => isPending(entry) || isUnavailable(entry),
        );
        const knownTotal = isPartlyKnown
          ? stageTotal(group.isTerminal)
          : undefined;
        const groupTotal =
          knownTotal ?? entries.reduce((sum, entry) => sum + entry.count, 0);
        const isSelected =
          entries.length > 0 &&
          entries.every((entry) => isChecked(entry.statuses));
        return (
          <div key={group.id} className={s.item()}>
            <RailCheckRow
              label={group.label}
              count={count(
                groupTotal,
                'neutral',
                knownTotal === undefined ? entries : [],
              )}
              isSelected={isSelected}
              isIndeterminate={
                !isSelected &&
                entries.some((entry) => isTouched(entry.statuses))
              }
              isStrong
              onChange={(isOn) => toggle(group.statuses, isOn)}
            />
            <div className={s.branch()}>{entries.map(statusRow)}</div>
          </div>
        );
      })}
    </div>
  );
}
