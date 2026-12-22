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
import { isTargetInvocationEntry } from './EntryCodecProvider';
import { tv } from '@restate/util-styles';
import {
  JournalEntriesContext,
  useJournalEntriesContext,
} from '../JournalContext';
import { useMemo } from 'react';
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
  // we don't see). Synthesized inline in FutureNode instead.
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

function fallbackLabel(ref: SingleRef): string {
  if (ref.CompletionId !== undefined) return `completion #${ref.CompletionId}`;
  if (ref.SignalIndex === 1) return 'cancel';
  if (ref.SignalIndex !== undefined) return `signal #${ref.SignalIndex}`;
  if (ref.SignalName !== undefined) return `signal "${ref.SignalName}"`;
  return '';
}

function FutureNode({
  future,
  invocation,
  isPending,
}: {
  future: InvocationFuture;
  invocation: Invocation;
  isPending: boolean;
}) {
  const group = getFutureGroup(future);
  if (group) {
    return (
      <>
        <div className="pl-2 font-mono text-xs font-medium text-subtle">
          {GROUP_LABELS[group.type]}
        </div>
        <div className="ml-2 flex flex-col gap-0.5 border-l border-default pl-1">
          {group.children.map((child, i) => (
            <FutureNode
              key={i}
              future={child}
              invocation={invocation}
              isPending={isPending}
            />
          ))}
        </div>
      </>
    );
  }

  const single = getSingleRef(future);
  const entry = single?.SignalName
    ? synthesizeSignalEntry(single.SignalName, isPending)
    : single
      ? findEntryForRef(single, invocation?.journal?.entries)
      : undefined;

  if (!entry) {
    return (
      <div className="font-mono text-2xs text-muted">
        {single && fallbackLabel(single)}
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
// popover is open (PopoverContent isn't mounted otherwise), and with
// `refetchOnMount: false` it just reads from the shared cache when the parent
// timeline has already loaded the journal.
function AwaitingOnContent({
  future,
  invocationId,
  isPending,
}: {
  future: InvocationFuture;
  invocationId: string;
  isPending: boolean;
}) {
  const { data, isPending: isLoading } =
    useGetCachedInvocationJournalWithInvocationV2(invocationId, {
      refetchOnMount: true,
    });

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
  invocation,
  isPending,
}: {
  future: InvocationFuture;
  invocation: NonNullable<Invocation>;
  isPending: boolean;
}) {
  const roots = unwrapCancelWrapper(future);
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
    }),
    [parentContext, invocation.id],
  );

  return (
    <JournalEntriesContext.Provider value={readOnlyContext}>
      <div className="flex flex-col gap-0.5 p-2">
        {roots.map((root, i) => (
          <FutureNode
            key={i}
            future={root}
            invocation={invocation}
            isPending={isPending}
          />
        ))}
      </div>
    </JournalEntriesContext.Provider>
  );
}

export function AwaitingOn({
  future,
  invocationId,
  invocation,
  state = 'running',
  isPending,
  className,
}: {
  future?: InvocationFuture;
  invocationId: string;
  invocation?: NonNullable<Invocation>;
  state?: AwaitingOnState;
  isPending: boolean;
  className?: string;
}) {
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
              invocation={invocation}
              isPending={isPending}
            />
          ) : (
            <AwaitingOnContent
              future={future}
              invocationId={invocationId}
              isPending={isPending}
            />
          )}
        </DropdownSection>
      </PopoverContent>
    </Popover>
  );
}
