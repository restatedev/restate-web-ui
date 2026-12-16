import { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { useGetInvocationsJournalWithInvocationsV2 } from '@restate/data-access-admin-api-hooks';
import { useMemo } from 'react';
import {
  getAttemptOpenKey,
  getSoleAttemptInvocationIds,
  type JournalDetail,
} from '@restate/features-invocation-ui';
import { isHiddenEntryName, type HiddenEntryMatcher } from './hiddenEntries';

const NO_OPEN_ATTEMPTS: ReadonlySet<string> = new Set();
const NO_NESTING_ATTEMPTS: ReadonlyMap<string, string> = new Map();

// Event types that the lifecycle viewer renders separately from the main
// timeline.
const LIFECYCLE_EVENT_TYPES = new Set([
  'Created',
  'Running',
  'Pending',
  'Scheduled',
  'Suspended',
  'Paused',
  'Retrying',
]);

// `depth` increases when nesting under a parent invocation
// (Call/OneWayCall/AttachInvocation). `parentCommand` lets non-command entries
// link back to the command they belong to.
export type CombinedJournalEntry = {
  invocationId: string;
  entry?: JournalEntryV2;
  depth: number;
  parentCommand?: JournalEntryV2;
  parentInvocationId?: string;
  commandPath?: number[];
  isInStep?: boolean;
};

type CommitEntry = Extract<
  JournalEntryV2,
  { type?: 'Commit'; category?: 'event' }
>;

function isCommit(entry: JournalEntryV2): entry is CommitEntry {
  return entry.type === 'Commit' && entry.category === 'event';
}

type LifecycleData = {
  createdEvent?: JournalEntryV2;
  lifeCycleEntries: JournalEntryV2[];
  cancelEvent?: JournalEntryV2;
};

// Lookup tables computed once per invocation so the render passes don't
// re-scan entries on every lookup.
type PreprocessedInvocationData = {
  entriesByIndex: Map<number, JournalEntryV2>;
  commandByRelatedIndex: Map<number, JournalEntryV2>;
  commandByCommandIndex: Map<number, JournalEntryV2>;
  relatedEntriesMap: Map<number, JournalEntryV2[]>;
  lastReferenceByInvocationId: Map<string, JournalEntryV2>;
  lifecycleData: LifecycleData;
};

const preprocessedByEntries = new WeakMap<
  JournalEntryV2[],
  PreprocessedInvocationData
>();

function getPreprocessedInvocationData(entries: JournalEntryV2[]) {
  let processed = preprocessedByEntries.get(entries);
  if (!processed) {
    processed = preprocessInvocationData(entries);
    preprocessedByEntries.set(entries, processed);
  }
  return processed;
}

// Call/OneWayCall/AttachInvocation commands point at another invocation whose
// journal is also loaded; getCombinedJournal recurses into them.
function isExpandable(
  entry: JournalEntryV2,
): entry is
  | Extract<JournalEntryV2, { type?: 'Call'; category?: 'command' }>
  | Extract<JournalEntryV2, { type?: 'OneWayCall'; category?: 'command' }>
  | Extract<
      JournalEntryV2,
      { type?: 'AttachInvocation'; category?: 'command' }
    > {
  return Boolean(
    entry.type &&
    ['Call', 'OneWayCall', 'AttachInvocation'].includes(entry.type) &&
    entry.category === 'command',
  );
}

function preprocessInvocationData(
  entries: JournalEntryV2[],
): PreprocessedInvocationData {
  const entriesByIndex = new Map<number, JournalEntryV2>();
  const commandByRelatedIndex = new Map<number, JournalEntryV2>();
  const commandByCommandIndex = new Map<number, JournalEntryV2>();
  const relatedEntriesMap = new Map<number, JournalEntryV2[]>();
  const lastReferenceByInvocationId = new Map<string, JournalEntryV2>();

  let createdEvent: JournalEntryV2 | undefined;
  let cancelEvent: JournalEntryV2 | undefined;
  const lifeCycleEntries: JournalEntryV2[] = [];

  // Pass 1: build index lookups, capture lifecycle events.
  for (const entry of entries) {
    if (typeof entry.index === 'number') {
      entriesByIndex.set(entry.index, entry);
    }

    if (entry.category === 'command') {
      if (entry.relatedIndexes) {
        for (const relatedIndex of entry.relatedIndexes) {
          commandByRelatedIndex.set(relatedIndex, entry);
        }
      }
      if (typeof entry.commandIndex === 'number') {
        commandByCommandIndex.set(entry.commandIndex, entry);
      }
      if (isExpandable(entry) && entry.invocationId) {
        lastReferenceByInvocationId.set(entry.invocationId, entry);
      }
    }

    if (
      !createdEvent &&
      entry.category === 'event' &&
      entry.type === 'Created'
    ) {
      createdEvent = entry;
    }

    if (
      !cancelEvent &&
      entry.category === 'notification' &&
      entry.type === 'Cancel'
    ) {
      cancelEvent = entry;
    }

    if (
      (entry.category === 'event' &&
        LIFECYCLE_EVENT_TYPES.has(String(entry.type))) ||
      (entry.category === 'notification' && entry.type === 'Cancel')
    ) {
      lifeCycleEntries.push(entry);
    }
  }

  // Pass 2: with entriesByIndex now complete, resolve each command's
  // related entries (skipping pending ones — they haven't completed yet).
  for (const entry of entries) {
    if (
      entry.category === 'command' &&
      entry.relatedIndexes &&
      entry.relatedIndexes.length > 0
    ) {
      const related: JournalEntryV2[] = [];
      for (const relatedIndex of entry.relatedIndexes) {
        const relatedEntry = entriesByIndex.get(relatedIndex);
        if (relatedEntry && !relatedEntry.isPending) {
          related.push(relatedEntry);
        }
      }
      if (typeof entry.index === 'number') {
        relatedEntriesMap.set(entry.index, related);
      }
    }
  }

  return {
    entriesByIndex,
    commandByRelatedIndex,
    commandByCommandIndex,
    relatedEntriesMap,
    lastReferenceByInvocationId,
    lifecycleData: {
      createdEvent,
      lifeCycleEntries,
      cancelEvent,
    },
  };
}

// Walks one invocation's entries, recursing into Call/OneWayCall/AttachInvocation
// targets depth-first so the result is a flat list spanning every loaded
// invocation. `visited` is a cycle guard for the invocation graph: if a
// back-edge exists (A → B → A) we'd loop forever, so revisiting bails out.
// When entries haven't loaded yet, returns a single placeholder so the row
// can still render a loading state.
type NestingAttempts = {
  openAttemptKeys: ReadonlySet<string>;
  nestingAttemptKeys: ReadonlyMap<string, string>;
};

function getNestingReferences(
  invocationId: string,
  entries: JournalEntryV2[],
  lastReferenceByInvocationId: Map<string, JournalEntryV2>,
  { openAttemptKeys, nestingAttemptKeys }: NestingAttempts,
) {
  if (!entries.some((entry) => entry.attemptKey)) {
    return lastReferenceByInvocationId;
  }
  const lastShown = new Map<string, JournalEntryV2>();
  const clicked = new Map<string, JournalEntryV2>();
  for (const entry of entries) {
    if (!isExpandable(entry) || !entry.invocationId) {
      continue;
    }
    if (
      entry.attemptKey &&
      !openAttemptKeys.has(getAttemptOpenKey(invocationId, entry.attemptKey))
    ) {
      continue;
    }
    lastShown.set(entry.invocationId, entry);
    if (
      entry.attemptKey &&
      nestingAttemptKeys.get(entry.invocationId) === entry.attemptKey
    ) {
      clicked.set(entry.invocationId, entry);
    }
  }
  return new Map([...lastReferenceByInvocationId, ...lastShown, ...clicked]);
}

function getCombinedJournal(
  invocationId: string,
  data: ReturnType<typeof useGetInvocationsJournalWithInvocationsV2>['data'],
  preprocessedData: Map<string, PreprocessedInvocationData>,
  nestingAttempts: NestingAttempts,
  depth = 0,
  visited: Set<string> = new Set(),
  parentInvocationId?: string,
  commandPath: number[] = [],
): CombinedJournalEntry[] {
  if (visited.has(invocationId)) {
    return [];
  }
  visited.add(invocationId);

  const entries = data?.[invocationId]?.journal?.entries;
  const processed = preprocessedData.get(invocationId);

  if (!entries || entries.length === 0) {
    return [{ invocationId, depth, commandPath }];
  }

  if (!processed) {
    return [{ invocationId, depth, commandPath }];
  }

  const {
    commandByRelatedIndex,
    commandByCommandIndex,
    lastReferenceByInvocationId,
  } = processed;

  const nestingReferences = getNestingReferences(
    invocationId,
    entries,
    lastReferenceByInvocationId,
    nestingAttempts,
  );
  const combinedEntries: CombinedJournalEntry[] = [];

  for (const entry of entries) {
    // Non-command entries link to their owning command either via their own
    // index (the command's relatedIndexes points at them) or via an
    // explicit relatedCommandIndex.
    let parentCommand: JournalEntryV2 | undefined;
    if (entry.category !== 'command' && typeof entry.index === 'number') {
      parentCommand =
        commandByRelatedIndex.get(entry.index) ??
        ('relatedCommandIndex' in entry &&
        typeof entry.relatedCommandIndex === 'number'
          ? commandByCommandIndex.get(entry.relatedCommandIndex)
          : undefined);
    }

    combinedEntries.push({
      invocationId,
      entry,
      depth,
      parentCommand,
      parentInvocationId,
      commandPath,
    });

    if (
      isExpandable(entry) &&
      entry.invocationId &&
      nestingReferences.get(entry.invocationId) === entry
    ) {
      const nestedEntries = getCombinedJournal(
        entry.invocationId,
        data,
        preprocessedData,
        nestingAttempts,
        depth + 1,
        visited,
        invocationId,
        typeof entry.commandIndex === 'number'
          ? [...commandPath, entry.commandIndex]
          : commandPath,
      );
      combinedEntries.push(...nestedEntries);
    }
  }

  return combinedEntries;
}

function isRepeatedNestedCreatedEntry(
  { entry, depth, invocationId, parentInvocationId }: CombinedJournalEntry,
  data: ReturnType<typeof useGetInvocationsJournalWithInvocationsV2>['data'],
) {
  return (
    depth > 0 &&
    entry?.category === 'event' &&
    entry.type === 'Created' &&
    data?.[invocationId]?.invoked_by_id === parentInvocationId
  );
}

function shouldIncludeEntry(
  entry: JournalEntryV2 | undefined,
  parentCommand: JournalEntryV2 | undefined,
  detail: JournalDetail,
  depth: number,
): boolean {
  // Placeholder rows are kept only at the root so the loading state still
  // renders; nested invocations whose journal hasn't loaded are dropped.
  if (!entry) {
    return depth === 0;
  }

  // Group entries are produced by the API (futureEntries.ts) but not
  // rendered in the timeline; their children appear in chronological order
  // at the top level.
  if (entry.category === 'group') {
    return false;
  }
  // Raw completion events are internal — results land on the command via
  // relatedEntries instead.
  if (entry.category === 'event' && entry.type === 'Completion') {
    return false;
  }
  // CallInvocationId notifications are an implementation detail.
  if (entry.category === 'notification' && entry.type === 'CallInvocationId') {
    return false;
  }
  // These three detail categories add rows that compact mode hides; each is
  // independently toggleable. (The `size` category toggles a payload badge in
  // the entry UI, not rows, so it isn't handled here.)
  // Completions: notifications already represented by their parent command.
  if (
    !detail.completions &&
    parentCommand &&
    entry.category === 'notification'
  ) {
    return false;
  }
  if (
    !detail.commits &&
    isCommit(entry) &&
    Boolean(entry.inStep || entry.afterStep)
  ) {
    return false;
  }
  // Transient retry errors.
  if (!detail.errors && entry.type === 'Event: TransientError') {
    return false;
  }
  // Lifecycle history: past Suspended/Paused rows. The currently-active one
  // always shows; past ones also appear in the lifecycle bar at the top.
  if (
    !detail.lifecycle &&
    entry.category === 'event' &&
    (entry.type === 'Suspended' || entry.type === 'Paused') &&
    entry.isPending !== true
  ) {
    return false;
  }
  // Paused and Suspended raw events live in the lifecycle viewer (transformed
  // into Paused/Suspended lifecycle entries by lifeCycles.ts), not the main
  // list.
  if (
    entry.category === 'event' &&
    (entry.type === 'Event: Paused' || entry.type === 'Event: Suspended')
  ) {
    return false;
  }
  return true;
}

// Flattens the multi-invocation journal into a single ordered list ready
// for rendering: preprocess once per invocation, then walk the call graph
// depth-first, filtering and extracting the root Input along the way.
export function useProcessedJournal(
  invocationId: string,
  data: ReturnType<typeof useGetInvocationsJournalWithInvocationsV2>['data'],
  detail: JournalDetail,
  hiddenEntryMatchersByInvocation: Map<string, HiddenEntryMatcher>,
  openAttemptKeys: ReadonlySet<string> = NO_OPEN_ATTEMPTS,
  nestingAttemptKeys: ReadonlyMap<string, string> = NO_NESTING_ATTEMPTS,
) {
  return useMemo(() => {
    const preprocessedData = new Map<string, PreprocessedInvocationData>();
    const relatedEntriesByInvocation = new Map<
      string,
      Map<number, JournalEntryV2[]>
    >();
    const lifecycleDataByInvocation = new Map<string, LifecycleData>();

    // Preprocess every loaded invocation up front; the recursion below
    // then does O(1) lookups per visit.
    if (data) {
      for (const [invId, invData] of Object.entries(data)) {
        const entries = invData?.journal?.entries;
        if (!entries) continue;

        const processed = getPreprocessedInvocationData(entries);
        preprocessedData.set(invId, processed);
        relatedEntriesByInvocation.set(invId, processed.relatedEntriesMap);
        lifecycleDataByInvocation.set(invId, processed.lifecycleData);
      }
    }

    const allCombinedEntries = data
      ? getCombinedJournal(invocationId, data, preprocessedData, {
          openAttemptKeys,
          nestingAttemptKeys,
        })
      : [];

    const nestingHosts = new Map<string, string>();
    allCombinedEntries.forEach(({ entry, depth }, position) => {
      const next = allCombinedEntries[position + 1];
      if (
        entry?.attemptKey &&
        isExpandable(entry) &&
        entry.invocationId &&
        next?.invocationId === entry.invocationId &&
        next.depth === depth + 1
      ) {
        nestingHosts.set(entry.invocationId, entry.attemptKey);
      }
    });

    // Only the *root* invocation's Input is surfaced; nested invocations'
    // Inputs are dropped from the timeline.
    let inputEntry: JournalEntryV2 | undefined;
    const entriesWithoutInput: CombinedJournalEntry[] = [];
    // Count of entries matched by a handler's hidden rules. They're dropped
    // from the list in compact mode (and shown when `detail.hidden` is on); the
    // count drives the "N entries hidden" footer either way.
    let hiddenEntriesCount = 0;
    const repeatedCreatedEntries = new Set<CombinedJournalEntry>();
    const shownRowCounts = new Map<string, number>();
    const actorInvocationIds = new Set(
      Object.entries(data ?? {})
        .filter(([, invocationData]) =>
          invocationData?.journal?.entries?.some(
            (entry) => entry.type === 'Attempt',
          ),
        )
        .map(([id]) => id),
    );
    const singleAttemptInvocationIds = getSoleAttemptInvocationIds(data ?? {});
    const stepShifts: { depth: number; shift: number }[] = [];
    let skipDeeperThan: number | undefined;

    for (const rawCombinedEntry of allCombinedEntries) {
      if (skipDeeperThan !== undefined) {
        if (rawCombinedEntry.depth > skipDeeperThan) {
          continue;
        }
        skipDeeperThan = undefined;
      }
      while (
        stepShifts.length > 0 &&
        rawCombinedEntry.depth <= stepShifts.at(-1)!.depth
      ) {
        stepShifts.pop();
      }
      const outerShift = stepShifts.at(-1)?.shift ?? 0;
      const attemptKey = rawCombinedEntry.entry?.attemptKey;
      const isStep = Boolean(
        attemptKey && rawCombinedEntry.entry?.type !== 'Attempt',
      );
      if (
        rawCombinedEntry.entry?.type === 'Running' &&
        rawCombinedEntry.entry.category === 'event' &&
        actorInvocationIds.has(rawCombinedEntry.invocationId)
      ) {
        continue;
      }
      const isSingleAttempt = singleAttemptInvocationIds.has(
        rawCombinedEntry.invocationId,
      );
      if (
        isSingleAttempt &&
        rawCombinedEntry.entry?.type === 'Attempt' &&
        rawCombinedEntry.entry.category === 'event' &&
        rawCombinedEntry.entry.resultType !== 'failure'
      ) {
        continue;
      }
      if (
        isStep &&
        !isSingleAttempt &&
        !openAttemptKeys.has(
          getAttemptOpenKey(rawCombinedEntry.invocationId, attemptKey),
        )
      ) {
        skipDeeperThan = rawCombinedEntry.depth;
        continue;
      }
      const stepShift = isStep
        ? (rawCombinedEntry.entry?.stepDepth ?? 1) - (isSingleAttempt ? 1 : 0)
        : 0;
      const isInStep = !isStep && stepShifts.length > 0;
      const combinedEntry =
        outerShift + stepShift > 0 || isInStep
          ? {
              ...rawCombinedEntry,
              depth: rawCombinedEntry.depth + outerShift + stepShift,
              isInStep,
            }
          : rawCombinedEntry;
      if (isStep) {
        stepShifts.push({
          depth: rawCombinedEntry.depth,
          shift: outerShift + stepShift,
        });
      }
      if (
        !shouldIncludeEntry(
          combinedEntry.entry,
          combinedEntry.parentCommand,
          detail,
          combinedEntry.depth,
        )
      ) {
        continue;
      }

      if (combinedEntry.entry?.type === 'Input') {
        if (combinedEntry.invocationId === invocationId) {
          inputEntry = combinedEntry.entry;
        }
        continue;
      }

      if (
        isHiddenEntryName(
          hiddenEntryMatchersByInvocation.get(combinedEntry.invocationId),
          (combinedEntry.entry as { name?: string } | undefined)?.name,
        )
      ) {
        hiddenEntriesCount += 1;
        if (!detail.hidden) {
          continue;
        }
      }

      if (isRepeatedNestedCreatedEntry(combinedEntry, data)) {
        repeatedCreatedEntries.add(combinedEntry);
      }
      shownRowCounts.set(
        combinedEntry.invocationId,
        (shownRowCounts.get(combinedEntry.invocationId) ?? 0) + 1,
      );
      entriesWithoutInput.push(combinedEntry);
    }

    return {
      hiddenEntriesCount,
      entriesWithoutInput:
        repeatedCreatedEntries.size === 0
          ? entriesWithoutInput
          : entriesWithoutInput.filter(
              (combinedEntry) =>
                !repeatedCreatedEntries.has(combinedEntry) ||
                (shownRowCounts.get(combinedEntry.invocationId) ?? 0) <= 1,
            ),
      inputEntry,
      relatedEntriesByInvocation,
      lifecycleDataByInvocation,
      nestingHosts,
    };
  }, [
    invocationId,
    data,
    detail,
    hiddenEntryMatchersByInvocation,
    openAttemptKeys,
    nestingAttemptKeys,
  ]);
}
