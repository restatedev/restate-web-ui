import type {
  InvocationFuture,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { DropdownSection } from '@restate/ui-dropdown';
import { Spinner } from '@restate/ui-loading';
import { Entry } from '../Entry';
import {
  useGetCachedInvocationJournalWithInvocationV2,
  useGetInvocationJournalWithInvocationV2,
  useWarmInvocationStatusDetails,
} from '@restate/data-access-admin-api-hooks';
import { CompleteFormHost } from './CompleteFormHost';
import { isTargetInvocationEntry } from './EntryCodecProvider';
import { createVisibilityObserver } from './createVisibilityObserver';
import { tv } from '@restate/util-styles';
import {
  JournalEntriesContext,
  useJournalEntriesContext,
} from '../JournalContext';
import {
  type CSSProperties,
  type PropsWithChildren,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { formatPlurals } from '@restate/util-intl';
import { useInvocationTableLook } from '../../InvocationTableLook';
import { statusFitStyles, useStatusFit } from '../../StatusFit';

type Invocation = ReturnType<
  typeof useGetInvocationJournalWithInvocationV2
>['data'];

const FUTURE_GROUP_KEYS = [
  'Attempt',
  'FirstCompleted',
  'AllCompleted',
  'FirstSucceededOrAllFailed',
  'AllSucceededOrFirstFailed',
  'Unknown',
] as const;

type FutureGroupKey = (typeof FUTURE_GROUP_KEYS)[number];

const GROUP_LABELS: Record<FutureGroupKey, string> = {
  Attempt: 'attempt',
  FirstCompleted: 'first completed',
  AllCompleted: 'all completed',
  FirstSucceededOrAllFailed: 'first succeeded or all failed',
  AllSucceededOrFirstFailed: 'all succeeded or first failed',
  Unknown: 'unknown',
};

function getFutureGroup(
  future: InvocationFuture,
): { type: FutureGroupKey; children: InvocationFuture[] } | undefined {
  const record = future as Partial<Record<FutureGroupKey, unknown>>;
  for (const type of FUTURE_GROUP_KEYS) {
    const children = record[type];
    if (Array.isArray(children)) {
      return { type, children: children as InvocationFuture[] };
    }
  }
  return undefined;
}

type SingleRef = {
  CompletionId?: number;
  SignalIndex?: number;
  SignalName?: string;
};

function getSingleRef(future: InvocationFuture): SingleRef | undefined {
  const single = (future as { Single?: unknown }).Single;
  if (!single || typeof single !== 'object') {
    return undefined;
  }
  return single as SingleRef;
}

function getFutureCompletionIds(future?: InvocationFuture): number[] {
  if (!future) {
    return [];
  }
  const group = getFutureGroup(future);
  if (group) {
    return group.children.flatMap((child) => getFutureCompletionIds(child));
  }
  const completionId = getSingleRef(future)?.CompletionId;
  return typeof completionId === 'number' ? [completionId] : [];
}

export function getAwaitedInvocationIds(
  future: InvocationFuture,
  entries: JournalEntryV2[] = [],
) {
  const completionIds = new Set(getFutureCompletionIds(future));
  return [
    ...new Set(
      entries.flatMap((entry) =>
        isTargetInvocationEntry(entry) &&
        entry.invocationId &&
        typeof entry.completionId === 'number' &&
        completionIds.has(entry.completionId)
          ? [entry.invocationId]
          : [],
      ),
    ),
  ];
}

function countFutureLeaves(future: InvocationFuture): number {
  const group = getFutureGroup(future);
  if (group) {
    return group.children.reduce(
      (acc, child) => acc + countFutureLeaves(child),
      0,
    );
  }
  return getSingleRef(future) ? 1 : 0;
}

// The runtime wraps the user's awaitable in an implicit FirstCompleted with a
// cancellation signal (SignalIndex 1) so cancellation can preempt it. Before
// protocol v7 the same set arrives as a flat Unknown group, which the runtime
// also treats as first-completed. That wrapper is plumbing, not user-facing
// intent — strip it from the tree.
// TODO: surface the cancel pathway as an explicit "can be cancelled" affordance
// elsewhere in the UI instead of silently hiding it here.
function unwrapCancelWrapper(future: InvocationFuture): InvocationFuture[] {
  const group = getFutureGroup(future);
  if (group?.type !== 'FirstCompleted' && group?.type !== 'Unknown') {
    return [future];
  }

  const hasCancel = group.children.some(
    (child) => getSingleRef(child)?.SignalIndex === 1,
  );
  if (!hasCancel) return [future];

  return group.children.filter(
    (child) => getSingleRef(child)?.SignalIndex !== 1,
  );
}

function findEntryForRef(
  ref: SingleRef,
  entries: JournalEntryV2[] | undefined,
): JournalEntryV2 | undefined {
  if (!entries) return undefined;
  if (typeof ref.CompletionId === 'number') {
    return entries.find((e) => e.completionId === ref.CompletionId);
  }
  if (typeof ref.SignalIndex === 'number') {
    if (ref.SignalIndex === 1) {
      return entries.find(
        (e) => e.category === 'notification' && e.type === 'Cancel',
      );
    }
    return entries.find(
      (e) =>
        e.category === 'notification' &&
        e.type === 'CompleteAwakeable' &&
        (e as { signalIndex?: number }).signalIndex === ref.SignalIndex,
    );
  }
  // SignalName refs are NOT looked up in the journal — the wire protocol gives
  // us only the name, so we can't disambiguate when multiple signals share it
  // (positional matching depends on the runtime's consumption pointer, which
  // we don't see). Synthesized inline in FutureEntry instead.
  return undefined;
}

// Builds a minimal Signal notification entry for a SignalName ref so we can
// render it via <Entry> without picking a (possibly wrong) journal row. The
// `isPending` flag matches the lifecycle entry's: a live (invocation-sourced)
// future has outstanding awaits; a historical (event-sourced) future is a
// past snapshot whose live state we don't know.
function synthesizeSignalEntry(
  signalName: string,
  isPending: boolean,
): JournalEntryV2 {
  return {
    category: 'notification',
    type: 'Signal',
    signalName,
    isPending,
    isAwaitingOn: true,
    isLoaded: true,
  } as JournalEntryV2;
}

function getFutureLabel(future: InvocationFuture): string {
  const group = getFutureGroup(future);
  if (group) return GROUP_LABELS[group.type];
  const ref = getSingleRef(future);
  if (ref?.CompletionId !== undefined) return `completion #${ref.CompletionId}`;
  if (ref?.SignalIndex === 1) return 'cancel';
  if (ref?.SignalIndex !== undefined) return `signal #${ref.SignalIndex}`;
  if (ref?.SignalName !== undefined) return `signal "${ref.SignalName}"`;
  return '';
}

function flattenFuture(
  future: InvocationFuture,
  depth = 0,
): { future: InvocationFuture; depth: number }[] {
  const children = getFutureGroup(future)?.children ?? [];
  return [
    { future, depth },
    ...children.flatMap((child) => flattenFuture(child, depth + 1)),
  ];
}

function getAwaitedRows(roots: InvocationFuture[]) {
  const seen = new Map<string, number>();
  return roots
    .flatMap((root) => flattenFuture(root))
    .map((row) => {
      const label = getFutureLabel(row.future);
      const repeats = seen.get(label) ?? 0;
      seen.set(label, repeats + 1);
      return { ...row, key: `${label}:${repeats}` };
    });
}

const DEPTH_INDENT_PX = 13;
const DEPTH_LINES =
  'repeating-linear-gradient(90deg, transparent 0 8px, var(--border-color-default) 8px 9px, transparent 9px 13px)';

const FIRST_ROWS = 40;
const ROW_HEIGHT_PX = 38;
const observeNearby = createVisibilityObserver({ scrollMargin: '600px' });

function AwaitedRow({
  depth,
  isLazy,
  isFirst,
  children,
}: PropsWithChildren<{ depth: number; isLazy: boolean; isFirst: boolean }>) {
  const ref = useRef<HTMLDivElement>(null);
  const [emptySize, setEmptySize] = useState<CSSProperties | undefined>(
    isLazy && !isFirst ? { height: ROW_HEIGHT_PX } : undefined,
  );
  if (!isLazy && emptySize) {
    setEmptySize(undefined);
  }
  useEffect(() => {
    const row = ref.current;
    if (!row || !isLazy) {
      return;
    }
    return observeNearby(row, (isNearby) => {
      if (isNearby) {
        setEmptySize(undefined);
      } else if (
        !row.contains(document.activeElement) &&
        !row.querySelector('[aria-expanded="true"]')
      ) {
        const size = { height: row.offsetHeight, minWidth: row.offsetWidth };
        setEmptySize((current) => current ?? size);
      }
    });
  }, [isLazy]);
  const indent = depth * DEPTH_INDENT_PX;
  return (
    <div
      ref={ref}
      className="bg-no-repeat pt-0.5"
      style={{
        paddingLeft: indent,
        backgroundImage: DEPTH_LINES,
        backgroundSize: `${indent}px 100%`,
        ...emptySize,
      }}
    >
      {!emptySize && children}
    </div>
  );
}

function FutureEntry({
  future,
  invocation,
  isPending,
}: {
  future: InvocationFuture;
  invocation: Invocation;
  isPending: boolean;
}) {
  const single = getSingleRef(future);
  const entry = single?.SignalName
    ? synthesizeSignalEntry(single.SignalName, isPending)
    : single
      ? findEntryForRef(single, invocation?.journal?.entries)
      : undefined;

  if (!entry) {
    return (
      <div className="font-mono text-2xs text-muted">
        {getFutureLabel(future)}
      </div>
    );
  }

  return <Entry entry={entry} invocation={invocation} depth={0} />;
}

const triggerStyles = tv({
  base: 'flex h-5 items-center gap-1 truncate rounded-md bg-surface/70 px-1.5 py-0.5 text-2xs font-normal',
  variants: {
    state: {
      suspended: 'text-secondary',
      running: 'text-info-strong',
    },
  },
});

const labelStyles = tv({ base: 'min-w-0 truncate' });

export type AwaitingOnState = 'suspended' | 'running';

// Rendered inside the popover body. The journal query only fires when the
// popover is open (PopoverContent isn't mounted otherwise).
function AwaitingOnContent({
  future,
  journalSize,
  invocationId,
  isPending,
}: {
  future: InvocationFuture;
  journalSize?: number;
  invocationId: string;
  isPending: boolean;
}) {
  const { data, isPending: isLoading } =
    useGetCachedInvocationJournalWithInvocationV2(invocationId);

  if (isLoading && !data) {
    return (
      <div className="flex items-center gap-1.5 p-2 text-2xs text-muted">
        <Spinner size="xs" />
        Loading…
      </div>
    );
  }

  if (!data) return null;

  return (
    <AwaitingOnEntries
      future={future}
      journalSize={journalSize}
      invocation={data}
      isPending={isPending}
    />
  );
}

export function countAwaitedEntries(future?: InvocationFuture) {
  if (!future) return 0;
  return unwrapCancelWrapper(future).reduce(
    (acc, root) => acc + countFutureLeaves(root),
    0,
  );
}

export function AwaitingOnEntries({
  future,
  journalSize,
  invocation,
  isPending,
}: {
  future: InvocationFuture;
  journalSize?: number;
  invocation: NonNullable<Invocation>;
  isPending: boolean;
}) {
  const rows = getAwaitedRows(unwrapCancelWrapper(future));
  const awaitedInvocationIds = useMemo(
    () => getAwaitedInvocationIds(future, invocation.journal?.entries),
    [future, invocation],
  );
  useWarmInvocationStatusDetails(awaitedInvocationIds, String(invocation.id), {
    enabled: awaitedInvocationIds.length > 0,
    refetchOnMount: false,
    refetchInterval: false,
  });
  const parentContext = useJournalEntriesContext();
  const readOnlyContext = useMemo(
    () => ({
      ...parentContext,
      disableExpand: true,
      hideOutput: true,
      disableAwaitingHighlight: true,
      referenceInvocationId: String(invocation.id),
      awaitedJournalSize: journalSize,
    }),
    [parentContext, invocation.id, journalSize],
  );

  return (
    <JournalEntriesContext.Provider value={readOnlyContext}>
      <div className="flex flex-col px-2 pt-1.5 pb-2">
        {rows.map(({ key, future, depth }, index) => (
          <AwaitedRow
            key={key}
            depth={depth}
            isLazy={rows.length > FIRST_ROWS}
            isFirst={index < FIRST_ROWS}
          >
            {getFutureGroup(future) ? (
              <div className="pl-2 font-mono text-xs font-medium text-subtle">
                {getFutureLabel(future)}
              </div>
            ) : (
              <FutureEntry
                future={future}
                invocation={invocation}
                isPending={isPending}
              />
            )}
          </AwaitedRow>
        ))}
      </div>
    </JournalEntriesContext.Provider>
  );
}

interface AwaitingOnProps {
  future?: InvocationFuture;
  journalSize?: number;
  invocationId: string;
  invocation?: NonNullable<Invocation>;
  state?: AwaitingOnState;
  isPending: boolean;
  className?: string;
}

export function AwaitingOn(props: AwaitingOnProps) {
  return (
    <CompleteFormHost key={props.invocationId}>
      <AwaitingOnPopover {...props} />
    </CompleteFormHost>
  );
}

function AwaitingOnPopover({
  future,
  journalSize,
  invocationId,
  invocation,
  state = 'running',
  isPending,
  className,
}: AwaitingOnProps) {
  const isCompact = useInvocationTableLook() === 'compact';
  const isFit = useStatusFit();
  const count = countAwaitedEntries(future);
  if (!future || count === 0) return null;
  const countWord = formatPlurals(count, { one: 'entry', other: 'entries' });
  const countLabel = `${count} ${countWord}`;
  const label = isPending ? `awaiting ${countLabel}` : `awaited ${countLabel}`;
  const title = isPending ? `Awaiting ${countLabel}` : `Awaited ${countLabel}`;
  const isShort = (isCompact || isFit) && isPending;
  const fit = statusFitStyles();
  return (
    <Popover>
      <PopoverTrigger>
        <Button
          variant="secondary"
          className={triggerStyles({
            state,
            className: [className, isFit ? fit.detail() : undefined],
          })}
          aria-label={isShort ? title : undefined}
        >
          {isShort && <Icon name={IconName.Hourglass} size="xs" />}
          {isShort && isFit ? (
            <span className={fit.detailCount()}>
              {count}
              <span className={fit.detailWord()}> {countWord}</span>
            </span>
          ) : (
            <span className={labelStyles()}>
              {isShort ? countLabel : label}
            </span>
          )}
          <Icon
            name={IconName.ChevronsUpDown}
            size="xs"
            tone="muted"
            className={isFit ? fit.detailChevrons() : undefined}
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="max-w-2xl">
        <DropdownSection
          title={title}
          className="overflow-hidden rounded-2xl bg-subtle *:text-xs"
        >
          {invocation ? (
            <AwaitingOnEntries
              future={future}
              journalSize={journalSize}
              invocation={invocation}
              isPending={isPending}
            />
          ) : (
            <AwaitingOnContent
              future={future}
              journalSize={journalSize}
              invocationId={invocationId}
              isPending={isPending}
            />
          )}
        </DropdownSection>
      </PopoverContent>
    </Popover>
  );
}
