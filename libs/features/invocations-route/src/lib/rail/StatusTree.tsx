import { useState, type CSSProperties } from 'react';
import { STATUS_LABELS } from '@restate/features-status-chart';
import { tv } from '@restate/util-styles';
import {
  formatCount,
  isOptionalStatus,
  toggleValues,
  type PopulationEntry,
} from './model';
import { RailCheckRow, RailCount, type RailCountTone } from './RailList';
import { countTone, splitStatusGroups, StatusBullet } from './statusGroups';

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
  const due = [
    ...byStatus.filter((entry) => entry.count > 0).map((entry) => entry.name),
    ...(selected ?? []),
  ].filter((name) => isOptionalStatus(name) && !revealed.has(name));
  if (due.length === 0) return revealed;
  const next = new Set([...revealed, ...due]);
  setRevealed(next);
  return next;
}

export function StatusTree({
  byStatus,
  selected,
  isLoading,
  isRefreshing,
  onChange,
}: {
  byStatus: PopulationEntry[];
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

  const count = (value: number, tone: RailCountTone) => (
    <RailCount
      value={formatCount(value)}
      tone={value === 0 ? 'empty' : tone}
      isLoading={isLoading}
    />
  );
  const isChecked = (statuses: string[]) =>
    statuses.every((status) => selected?.has(status));
  const isTouched = (statuses: string[]) =>
    statuses.some((status) => selected?.has(status));
  const toggle = (statuses: string[], isOn: boolean) =>
    onChange(toggleValues(selected, statuses, isOn, known));

  const statusRow = (entry: PopulationEntry) => {
    const isEmpty = !isLoading && !entry.isUnknown && entry.count === 0;
    return (
      <RailCheckRow
        key={entry.name}
        label={entry.label ?? STATUS_LABELS[entry.name] ?? entry.name}
        title={entry.hint}
        count={
          entry.isUnknown ? (
            <RailCount value="–" tone="empty" isLoading={isLoading} />
          ) : (
            count(entry.count, countTone(entry.name, entry.count))
          )
        }
        leading={<StatusBullet name={entry.name} isEmpty={isEmpty} />}
        isSelected={isChecked(entry.statuses)}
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
        const groupTotal = entries.reduce((sum, entry) => sum + entry.count, 0);
        const isSelected =
          entries.length > 0 &&
          entries.every((entry) => isChecked(entry.statuses));
        return (
          <div key={group.id} className={s.item()}>
            <RailCheckRow
              label={group.label}
              count={count(groupTotal, 'neutral')}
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
