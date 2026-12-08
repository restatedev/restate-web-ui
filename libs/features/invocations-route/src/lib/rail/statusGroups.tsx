import { DEFAULT_STYLE, STATUS_STYLE } from '@restate/features-status-chart';
import { tv } from '@restate/util-styles';
import {
  hiddenStatus,
  isOptionalStatus,
  isTerminalStatus,
  type PopulationEntry,
} from './model';
import type { RailCountTone } from './RailList';

const FACET_ORDER = [
  'scheduled',
  'new',
  'ready',
  'yielded',
  'backing-off',
  'running',
  'suspended',
  'paused',
  'succeeded',
  'failed',
  'cancelled',
  'killed',
];

const PROBLEM_TONES: Record<string, RailCountTone> = {
  'backing-off': 'warning',
  paused: 'warning',
  failed: 'danger',
};

export function isProblemStatus(name: string) {
  return Object.hasOwn(PROBLEM_TONES, name);
}

export function countTone(name: string, count: number): RailCountTone {
  if (count === 0) return 'empty';
  return PROBLEM_TONES[name] ?? 'neutral';
}

const styles = tv({
  slots: {
    bullet:
      'h-3 w-3 shrink-0 rounded-full border-[1.5px] shadow-[inset_0_1px_0_0_--theme(--box-shadow-color-highlight/35%)] swatch',
  },
  variants: {
    isEmpty: { true: { bullet: 'opacity-60' } },
    dashed: { true: { bullet: 'border-dashed' } },
  },
});

export function StatusBullet({
  name,
  isEmpty,
}: {
  name: string;
  isEmpty?: boolean;
}) {
  const style = STATUS_STYLE[name] ?? DEFAULT_STYLE;
  const s = styles({ dashed: Boolean(style.borderType), isEmpty });
  return (
    <span
      aria-hidden
      className={s.bullet()}
      style={{ backgroundColor: style.fillLight, borderColor: style.stroke }}
    />
  );
}

export function orderedStatuses(
  byStatus: PopulationEntry[],
  revealed: ReadonlySet<string>,
) {
  const position = (name: string) => {
    const index = FACET_ORDER.indexOf(name);
    return index === -1 ? FACET_ORDER.length : index;
  };
  return byStatus
    .filter((entry) => !hiddenStatus(entry, revealed))
    .sort((a, b) => position(a.name) - position(b.name));
}

function isCompleted(entry: PopulationEntry) {
  return entry.statuses.every(isTerminalStatus);
}

function withEveryStatus(byStatus: PopulationEntry[]) {
  const covered = new Set(byStatus.flatMap(({ statuses }) => statuses));
  const missing = FACET_ORDER.filter((name) => !covered.has(name)).map(
    (name): PopulationEntry => ({ name, count: 0, statuses: [name] }),
  );
  return [...byStatus, ...missing];
}

const FAILURE_STATUSES = ['failed', 'cancelled', 'killed'];

function withFailureRows(byStatus: PopulationEntry[]) {
  const merged = byStatus.find(
    ({ statuses }) =>
      statuses.length > 1 &&
      statuses.every((status) => FAILURE_STATUSES.includes(status)),
  );
  if (!merged) return byStatus;
  const others = merged.statuses.filter((status) => status !== 'failed');
  return [
    ...byStatus.filter((entry) => entry !== merged),
    {
      name: 'failed',
      hint: 'Includes cancelled and killed for this view',
      count: merged.count,
      statuses: ['failed'],
    },
    ...others.map((name): PopulationEntry => ({
      name,
      hint: 'Counted in Failed for this view',
      count: 0,
      isUnknown: true,
      statuses: [name],
    })),
  ];
}

function statusesWithin(entries: PopulationEntry[], isTerminal: boolean) {
  return Array.from(
    new Set([
      ...FACET_ORDER.filter((name) => isTerminalStatus(name) === isTerminal),
      ...entries.flatMap(({ statuses }) => statuses),
    ]),
  );
}

function statusGroup(
  id: string,
  label: string,
  entries: PopulationEntry[],
  isTerminal: boolean,
) {
  const statuses = statusesWithin(entries, isTerminal);
  const shown = new Set(entries.flatMap((entry) => entry.statuses));
  return {
    id,
    label,
    entries,
    statuses,
    isTerminal,
    hiddenStatuses: statuses.filter((status) => !shown.has(status)),
  };
}

export type StatusGroup = ReturnType<typeof statusGroup>;

export function splitStatusGroups(
  byStatus: PopulationEntry[],
  revealed: ReadonlySet<string>,
): StatusGroup[] {
  const ordered = orderedStatuses(
    withFailureRows(withEveryStatus(byStatus)),
    revealed,
  );
  return [
    statusGroup(
      'notcompleted',
      'Not completed',
      ordered.filter((entry) => !isCompleted(entry)),
      false,
    ),
    statusGroup('completed', 'Completed', ordered.filter(isCompleted), true),
  ];
}

export function statusesToReveal(
  byStatus: PopulationEntry[],
  selected: ReadonlySet<string> | undefined,
  revealed: ReadonlySet<string>,
) {
  const hasCount = (name: string) =>
    byStatus.some((entry) => entry.name === name && entry.count > 0);
  const isShown = (name: string) =>
    !isOptionalStatus(name) || revealed.has(name) || hasCount(name);
  const chosen = FACET_ORDER.filter((name) => selected?.has(name));
  const isAnchored = chosen.some(
    (name) => !isTerminalStatus(name) && isShown(name),
  );
  return FACET_ORDER.filter(
    (name) =>
      isOptionalStatus(name) &&
      !revealed.has(name) &&
      (hasCount(name) || (!isAnchored && chosen.includes(name))),
  );
}

export function withoutLoneHiddenStatuses(
  values: string[] | undefined,
  groups: StatusGroup[],
) {
  if (!values) return values;
  const chosen = new Set(values);
  const lone = new Set(
    groups
      .filter(
        (group) =>
          !group.entries.some((entry) =>
            entry.statuses.some((status) => chosen.has(status)),
          ),
      )
      .flatMap((group) => group.hiddenStatuses),
  );
  const kept = values.filter((value) => !lone.has(value));
  return kept.length > 0 ? kept : undefined;
}
