import type {
  components,
  InvocationStatus,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import {
  Dispatch,
  memo,
  type MouseEvent,
  RefCallback,
  RefObject,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  useHref,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router';
import type { VirtualItem } from '@tanstack/react-virtual';
import { getDuration, SnapshotTimeProvider } from '@restate/util-snapshot-time';
import { Link } from '@restate/ui-link';
import { Icon, IconName } from '@restate/ui-icons';
import { Button } from '@restate/ui-button';
import { HoverTooltip } from '@restate/ui-tooltip';
import { useRestateContext } from '@restate/features-restate-context';
import { ErrorBanner } from '@restate/ui-error';
import { ServiceCatalogProvider } from '@restate/features-service-target';
import {
  JournalContextProvider,
  JournalInvocationProvider,
  JournalAttemptsProvider,
  getOpenAttemptKeys,
  getSoleAttemptInvocationIds,
  type TimelineWarp,
  useJournalTimelineContext,
} from '@restate/features-invocation-ui';
import { Spinner, StatusDot } from '@restate/ui-loading';
import { Entry } from '@restate/features-invocation-ui';
import { useFailureRelatedCommandIndex } from '@restate/features-invocation-ui';
import { Input } from '@restate/features-invocation-ui';
import { isTargetInvocationEntry } from '@restate/features-invocation-ui';
import {
  EntryProgress,
  hasEntryProgress,
  timelineBaselineStyles,
} from './EntryProgress';
import { TIMELINE_DRAW_WINDOW_INSET } from './TimelineScale';
import { SegmentWidthProvider } from './segmentWidth';
import {
  drawsSendTrail,
  getSendInvocationId,
  type SendChild,
} from './sendChild';
import {
  PortalProvider,
  UnitsPortalTarget,
  ViewportSelectorPortalTarget,
  ZoomControlsPortalTarget,
} from './Portals';
import { LifeCycleProgress } from './LifeCycleProgress';
import { StartDateTimeUnit } from './Units';
import { ScrollableTimeline } from './ScrollableTimeline';
import { ErrorBoundary } from './ErrorBoundry';
import { tv } from '@restate/util-styles';
import {
  isCompletedInvocationStatus,
  useWarmInvocationStatusDetails,
  useGetInvocationsJournalWithInvocationsV2,
} from '@restate/data-access-admin-api-hooks';
import { formatDurations, formatPlurals } from '@restate/util-intl';
import {
  TimelineEngineProvider,
  useTimelineEngineContext,
} from '@restate/ui-timeline-zoom';
import {
  ContentPanelHeader,
  ContentPanelSection,
  ContentPanelToolbar,
} from '@restate/ui-content-panel';
import {
  CombinedJournalEntry,
  useProcessedJournal,
} from './useProcessedJournal';
import { useContainerWidth } from './useContainerWidth';
import { useCollapseIdleTime, useIdleTimeWarp } from './useIdleTimeWarp';
import {
  CollapseIdleTimeToggle,
  IdleGapActionsProvider,
} from './IdleGapBreaks';
import {
  useWindowedRows,
  useRecycledRows,
  type RowSlot,
  useWindowScrollMargin,
  type RenderWindowOptions,
} from '@restate/util-render-window';
import {
  getExpandIdsToDrop,
  getFocusInvocationId,
  getFocusViewport,
  getInitialInvocationIds,
  getJournalScrollBounds,
} from './journalFocus';
import { getRowKeys, getRowGroup } from './journalRowKeys';
import {
  findLineRow,
  getLineHash,
  getRowLinePath,
  LAST_FAILURE_HASH,
  parseLineHash,
} from './journalLineLinks';
import {
  getEventRelatedInvocationIds,
  getReferencedInvocationIds,
  getShownInvocationIds,
} from './referencedInvocations';
import { Retention } from '@restate/features-invocation-ui';
import {
  COMPACT_DETAIL,
  useJournalDetail,
  type JournalDetail,
} from '@restate/features-invocation-ui';
import { JournalDetailToggle } from './JournalDetailToggle';
import { JournalFollow } from './JournalFollow';
import { useHiddenEntryMatchers } from './hiddenEntries';
import {
  JournalSplitSeparator,
  journalSplitStyles,
  useJournalSplit,
} from './JournalSplit';
import {
  getPastRetries,
  getProblemRowKey,
  getRetryKey,
  type PastRetries,
  type ProblemTone,
} from './problemRows';
import {
  INPUT_ROW,
  ProblemChildCheck,
  useJournalProblems,
} from './useJournalProblems';
import { JournalProblemsBar } from './JournalProblemsBar';
import { PastRetriesBadge } from './PastRetriesBadge';

const virtualListStyles = tv({
  base: 'overflow-clip',
  variants: {
    isFit: {
      true: '@container/journal',
      false: '',
    },
  },
});

const virtualTimelineStyles = tv({
  variants: {
    scrolling: {
      true: '[&_.transition-all]:transition-none',
    },
  },
});

const virtualRowStyles = tv({
  base: 'isolate translate-0 [contain:layout]',
  variants: {
    isFocused: {
      true: 'bg-accent-subtle/50',
      false: '',
    },
    hasTimeline: {
      true: 'border-b border-transparent pr-2 pl-2',
      false: '',
    },
  },
});

const inputHeaderStyles = tv({
  base: 'relative flex h-full min-w-0 items-center',
  variants: {
    isActive: {
      true: 'bg-accent-subtle/50',
      false: '',
    },
  },
});

const liveStyles = tv({
  base: 'flex items-center gap-1 rounded-sm px-2 text-xs font-semibold text-muted uppercase',
  variants: {
    isLive: {
      true: '',
      false: '',
    },
  },
});

const LIVE_EDGE_THRESHOLD_MS = 500;
const JOURNAL_BOTTOM_PADDING_PX = 50;

// Trailing headroom appended to a completed trace's timeline so the final
// entries (and their right-aligned duration labels) sit a little inside the
// right edge instead of flush against it. Expressed as a fraction of the trace
// duration, so at the default full-trace view it reads as a constant ~5% gap
// and stays consistent between the overview selector and the main timeline. Not
// applied while live — there the now-edge/follow window governs the right side.
const TIMELINE_COMPLETED_END_HEADROOM_RATIO = 0.05;

function hasNonCompletedReferencedInvocations(
  invocationIds: string[],
  invocations?: Record<
    string,
    components['schemas']['InvocationStatusResult'] | undefined
  >,
) {
  return invocationIds.some((invocationId) => {
    const invocation = invocations?.[invocationId];
    return !isCompletedInvocationStatus(invocation?.status);
  });
}

function findCommandRow(
  entries: CombinedJournalEntry[],
  invocationId: string,
  commandIndex?: number,
) {
  if (typeof commandIndex !== 'number') {
    return -1;
  }
  return entries.findIndex(
    ({ invocationId: entryInvocationId, entry }) =>
      entryInvocationId === invocationId &&
      entry?.category === 'command' &&
      entry.commandIndex === commandIndex,
  );
}

const LIVE_REFETCH_MIN_MS = 1_000;
const LIVE_REFETCH_MAX_MS = 10_000;
const ENTRIES_PER_REFETCH_MS = 10;
const MAX_ENTRIES_WITHOUT_TIMELINE = 50;
const JOURNAL_BUFFER =
  typeof CSS !== 'undefined' && CSS.supports('-moz-appearance', 'none')
    ? { batch: 4, lead: 44, idleRowsAbove: 100, idleRowsBelow: 180 }
    : { batch: 18, lead: 64, idleRowsAbove: 80, idleRowsBelow: 80 };
const JOURNAL_RENDER_WINDOW: RenderWindowOptions = {
  overscan: 16,
  scrollAhead: 44,
  idleRowsAbove: JOURNAL_BUFFER.idleRowsAbove,
  idleRowsBelow: JOURNAL_BUFFER.idleRowsBelow,
  step: 10,
  maxGrowth: 16,
  idleStep: 12,
};

type JournalInvocation = ReturnType<
  typeof useGetInvocationsJournalWithInvocationsV2
>['data'][string];

function getLiveRefetchInterval(entryCount = 0) {
  return Math.min(
    LIVE_REFETCH_MAX_MS,
    Math.max(LIVE_REFETCH_MIN_MS, entryCount / ENTRIES_PER_REFETCH_MS),
  );
}

const commandCounts = new WeakMap<
  JournalEntryV2[],
  { rows: number; journal: number }
>();
function countCommands(entries?: JournalEntryV2[]) {
  if (!entries) return undefined;
  const cached = commandCounts.get(entries);
  if (cached) return cached;
  const count = { rows: 0, journal: 0 };
  for (const entry of entries) {
    if (entry.category !== 'command') continue;
    count.rows += 1;
    if (!entry.attemptKey) count.journal += 1;
  }
  commandCounts.set(entries, count);
  return count;
}

function hasPendingJournalUpdates(invocation?: JournalInvocation) {
  return (
    !invocation?.completed_at ||
    invocation.journal_commands_size !==
      countCommands(invocation.journal?.entries)?.journal
  );
}

export interface JournalV2Props {
  invocationId: string;
  className?: string;
  timelineWidth?: number;
  showApiError?: boolean;
  withTimeline?: boolean;
  // Tenant view hides the SQL introspection link; the main app keeps it by default.
  showIntrospection?: boolean;
  withVqueueSnapshot?: boolean;
}

function journalScrollBounds(list: HTMLElement) {
  const stickyHeight = getComputedStyle(list).getPropertyValue(
    '--cp-sticky-area-height',
  );
  return getJournalScrollBounds(
    window.innerHeight,
    Number.parseFloat(stickyHeight) || 0,
  );
}

function scrollAfterJournalLayout(
  list: HTMLElement,
  offset: number,
  alignment: 'center' | 'focus',
  onScroll: () => void,
) {
  let frame = 0;
  const observer = new ResizeObserver(() => {
    observer.disconnect();
    frame = requestAnimationFrame(() => {
      if (!list.isConnected) {
        return;
      }
      const listTop = list.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({
        top: listTop + offset - journalScrollBounds(list)[alignment],
      });
      onScroll();
    });
  });
  observer.observe(list);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}

export function JournalV2({
  invocationId,
  className,
  timelineWidth = 0.5,
  showApiError = true,
  withTimeline = true,
  showIntrospection = true,
  withVqueueSnapshot = true,
}: JournalV2Props) {
  const [isLive, setIsLive] = useState(true);
  const [isFollowing, setIsFollowing] = useState(false);
  const isUserScrollingRef = useRef(false);
  const [searchParams] = useSearchParams();
  const [invocationIds, setInvocationIds] = useState(() =>
    withTimeline
      ? getInitialInvocationIds(String(invocationId), searchParams)
      : [String(invocationId)],
  );
  const focusInvocationId = withTimeline
    ? getFocusInvocationId(searchParams)
    : undefined;
  const {
    data,
    isPending,
    error: apiError,
    refetch,
    dataUpdatedAt: allQueriesDataUpdatedAt,
  } = useGetInvocationsJournalWithInvocationsV2(
    invocationIds,
    {
      refetchOnMount: true,
      staleTime: 0,
      refetchInterval(query) {
        if (
          isLive &&
          !isUserScrollingRef.current &&
          query.state.status === 'success' &&
          hasPendingJournalUpdates(query.state.data)
        ) {
          return getLiveRefetchInterval(
            query.state.data?.journal?.entries?.length,
          );
        } else {
          return false;
        }
      },
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: false,
    },
    withVqueueSnapshot ? invocationId : undefined,
  );

  const hiddenEntryMatchersByInvocation = useHiddenEntryMatchers(data);
  const [attemptToggles, setAttemptToggles] = useState<
    ReadonlyMap<string, boolean>
  >(() => new Map());
  const openAttemptKeys = useMemo(
    () => getOpenAttemptKeys(data ?? {}, attemptToggles),
    [data, attemptToggles],
  );
  const toggleAttempt = useCallback((key: string, isOpen: boolean) => {
    setAttemptToggles((toggles) => new Map(toggles).set(key, isOpen));
  }, []);
  const soleAttemptInvocationIds = useMemo(
    () => getSoleAttemptInvocationIds(data ?? {}),
    [data],
  );
  const attemptsContext = useMemo(
    () => ({
      openKeys: openAttemptKeys,
      soleInvocationIds: soleAttemptInvocationIds,
      toggle: toggleAttempt,
    }),
    [openAttemptKeys, soleAttemptInvocationIds, toggleAttempt],
  );

  // The detailed-view selection lives in the URL (?detail=). The toggle is only
  // shown on the full timeline view; embedded previews (withTimeline={false})
  // stay compact and don't read or write the URL. The `hidden` category is only
  // offered when a loaded handler actually defines hidden entries.
  const hasCommits = useMemo(
    () =>
      Object.values(data ?? {}).some((invocation) =>
        invocation?.journal?.entries?.some((entry) => entry.type === 'Commit'),
      ),
    [data],
  );
  const isActorJournal = useMemo(() => {
    const invocations = Object.values(data ?? {});
    return (
      invocations.length > 0 &&
      invocations.every((invocation) =>
        invocation?.journal?.entries?.some((entry) => entry.type === 'Attempt'),
      )
    );
  }, [data]);
  const journalDetail = useJournalDetail({
    hasHiddenEntries: hiddenEntryMatchersByInvocation.size > 0,
    hasCommits,
    isActorJournal,
  });
  const detail = withTimeline ? journalDetail.detail : COMPACT_DETAIL;

  const [nestingAttemptKeys, setNestingAttemptKeys] = useState<
    ReadonlyMap<string, string>
  >(() => new Map());
  const addInvocationId = useCallback((id: string, attemptKey?: string) => {
    setInvocationIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
    setNestingAttemptKeys((keys) => {
      const next = new Map(keys);
      if (attemptKey) {
        next.set(id, attemptKey);
      } else {
        next.delete(id);
      }
      return next;
    });
  }, []);
  const removeInvocationId = useCallback((idToBeRemoved: string) => {
    setInvocationIds((ids) => {
      return ids.filter((id) => id !== idToBeRemoved);
    });
  }, []);

  const journalAndInvocationData = data?.[invocationId];
  const introspectionQuery = journalAndInvocationData?.journal?.entries?.some(
    (entry) => entry.type === 'Attempt',
  )
    ? `SELECT id, appended_at, event_type, event_json FROM sys_journal_events WHERE id = '${journalAndInvocationData.id}' ORDER BY appended_at`
    : `SELECT id, index, appended_at, entry_type, name, entry_lite_json AS metadata FROM sys_journal WHERE id = '${journalAndInvocationData?.id}'`;

  const { baseUrl, onAnalyticsEvent } = useRestateContext();
  const split = useJournalSplit(1 - timelineWidth);
  const entriesPanelId = useId();
  const { columns: splitColumns, timelineOverlay: splitTimelineOverlay } =
    journalSplitStyles();

  const {
    entriesWithoutInput: allEntriesWithoutInput,
    inputEntry,
    relatedEntriesByInvocation,
    lifecycleDataByInvocation,
    hiddenEntriesCount,
    nestingHosts,
  } = useProcessedJournal(
    invocationId,
    data,
    detail,
    hiddenEntryMatchersByInvocation,
    openAttemptKeys,
    nestingAttemptKeys,
  );
  const hasMoreEntries =
    !withTimeline &&
    allEntriesWithoutInput.length > MAX_ENTRIES_WITHOUT_TIMELINE;
  const entriesWithoutInputUnfiltered = withTimeline
    ? allEntriesWithoutInput
    : allEntriesWithoutInput.slice(0, MAX_ENTRIES_WITHOUT_TIMELINE);

  const invocationApiError = apiError?.[invocationId];
  const dataUpdatedAt = allQueriesDataUpdatedAt[invocationId]!;
  const shownInvocationIds = useMemo(
    () => getShownInvocationIds(invocationId, allEntriesWithoutInput),
    [invocationId, allEntriesWithoutInput],
  );
  const latestDataUpdatedAt = Math.max(
    dataUpdatedAt,
    ...[...shownInvocationIds].map((id) => allQueriesDataUpdatedAt[id] ?? 0),
  );

  const start = journalAndInvocationData
    ? new Date(
        journalAndInvocationData?.created_at ??
          new Date(dataUpdatedAt).toISOString(),
      ).getTime()
    : 0;
  const areAllInvocationsCompleted = [...shownInvocationIds].every(
    (id) => !data[id] || data[id]?.completed_at,
  );
  const snapshotAt = areAllInvocationsCompleted
    ? dataUpdatedAt
    : latestDataUpdatedAt;
  const maxEntryTimestamp = useMemo(
    () =>
      entriesWithoutInputUnfiltered.reduce(
        (max, { entry }) =>
          Math.max(
            max,
            entry?.end
              ? new Date(entry.end).getTime()
              : entry?.start
                ? new Date(entry.start).getTime()
                : -1,
          ),
        -Infinity,
      ),
    [entriesWithoutInputUnfiltered],
  );
  const [containerWidthRef, containerWidthPx] = useContainerWidth();
  const [collapseIdleTime, setCollapseIdleTime] = useCollapseIdleTime();
  const rawEntryLists = useMemo(
    () =>
      [...shownInvocationIds].map((id) => data?.[id]?.journal?.entries ?? []),
    [shownInvocationIds, data],
  );
  const { warp, toggleGap, isAnimating, layoutWidthPx, breakCount } =
    useIdleTimeWarp({
      rawEntryLists,
      start,
      now: latestDataUpdatedAt,
      openUntil: areAllInvocationsCompleted ? undefined : latestDataUpdatedAt,
      widthPx: containerWidthPx,
      isEnabled: Boolean(withTimeline) && collapseIdleTime,
      isAvailable: Boolean(withTimeline),
    });
  const reportedIdleTimeFor = useRef<string>(undefined);
  useEffect(() => {
    if (breakCount === 0 || reportedIdleTimeFor.current === invocationId) {
      return;
    }
    reportedIdleTimeFor.current = invocationId;
    onAnalyticsEvent?.('idle_time_available', {
      collapsed: collapseIdleTime,
      breaks: breakCount,
      live: !areAllInvocationsCompleted,
    });
  }, [
    breakCount,
    invocationId,
    collapseIdleTime,
    areAllInvocationsCompleted,
    onAnalyticsEvent,
  ]);
  const lastGap = warp.gaps.at(-1);
  const isIdleNow = Boolean(lastGap?.isOpen && !lastGap.isExpanded);
  const gapLayout =
    warp.gaps.length > 0
      ? `${layoutWidthPx}|${warp.gaps
          .map((gap) => `${gap.start}:${gap.isExpanded}:${gap.isOpen}`)
          .join(',')}`
      : '';
  const rangeKey = isAnimating
    ? `${gapLayout}@${warp.toTimeline(latestDataUpdatedAt)}`
    : gapLayout;
  const timelineMaxEntry = warp.toTimeline(maxEntryTimestamp);
  const completedTimelineEnd = warp.toTime(
    timelineMaxEntry > start
      ? timelineMaxEntry +
          (timelineMaxEntry - start) * TIMELINE_COMPLETED_END_HEADROOM_RATIO
      : timelineMaxEntry,
  );
  const end = journalAndInvocationData
    ? Math.max(
        areAllInvocationsCompleted ? completedTimelineEnd : maxEntryTimestamp,
        !areAllInvocationsCompleted ? latestDataUpdatedAt : -1,
      )
    : 0;

  const { commandIndex: failureCommandIndex } = useFailureRelatedCommandIndex(
    journalAndInvocationData,
    { enabled: withTimeline },
  );
  const journalProblems = useJournalProblems({
    enabled: Boolean(withTimeline),
    invocationId,
    data,
    rows: entriesWithoutInputUnfiltered,
    inputEntry,
    showErrors: Boolean(detail.errors),
    failureCommandIndex,
  });
  const entriesWithoutInput = journalProblems.entries;
  const shownProblemRows = journalProblems.navigableRows;
  const activeProblemIndex = journalProblems.activeProblemIndex;
  const activeProblemPosition = journalProblems.activeProblemPosition;
  // The server returns an empty `entries` array when the journal has been
  // purged (or was never written). Detect this once everything has loaded so
  // we can surface a "Journal was purged" message instead of an empty pane.
  const isJournalEmpty =
    !isPending[invocationId] &&
    !invocationApiError &&
    Boolean(journalAndInvocationData) &&
    (journalAndInvocationData?.journal?.entries?.length ?? 0) === 0;

  const rowKeys = useMemo(
    () => getRowKeys(entriesWithoutInput),
    [entriesWithoutInput],
  );
  const getItemKey = useCallback(
    (index: number) => rowKeys[index] ?? index,
    [rowKeys],
  );
  const rootEntries = journalAndInvocationData?.journal?.entries;
  const rootCommandCount = countCommands(rootEntries)?.rows ?? 0;
  const journalEndRef = useRef<HTMLDivElement>(null);
  const entriesListRef = useRef<HTMLDivElement>(null);
  const [entriesListCallbackRef, scrollMargin] =
    useWindowScrollMargin(entriesListRef);
  const virtualizer = useWindowedRows({
    count: entriesWithoutInput.length,
    estimateSize: () => 36,
    scrollMargin,
    getItemKey,
    options: JOURNAL_RENDER_WINDOW,
    lead: JOURNAL_BUFFER.lead,
    batch: JOURNAL_BUFFER.batch,
    recycle: true,
    isLive: isLive && !areAllInvocationsCompleted,
  });
  const isUserScrolling = virtualizer.isScrolling && !isFollowing;
  useLayoutEffect(() => {
    isUserScrollingRef.current = isUserScrolling;
  });
  const totalSize = virtualizer.getTotalSize();
  const virtualItems = virtualizer.getVirtualItems();

  const { ownFailureEntry } = journalProblems;
  const failureRowIndex = useMemo(
    () =>
      ownFailureEntry
        ? entriesWithoutInput.findLastIndex(
            (row) => row.entry === ownFailureEntry,
          )
        : findCommandRow(
            entriesWithoutInput,
            invocationId,
            failureCommandIndex,
          ),
    [entriesWithoutInput, invocationId, failureCommandIndex, ownFailureEntry],
  );
  const failureRow =
    failureRowIndex >= 0
      ? virtualizer.measurementsCache[failureRowIndex]
      : undefined;

  const { pathname, search, hash, key: locationKey } = useLocation();
  const navigate = useNavigate();
  const lineHrefBase = useHref({ pathname, search });
  const linePath = useMemo(
    () => (withTimeline ? parseLineHash(hash) : undefined),
    [withTimeline, hash],
  );
  const lineRow = useMemo(
    () =>
      linePath
        ? findLineRow(entriesWithoutInputUnfiltered, linePath)
        : undefined,
    [linePath, entriesWithoutInputUnfiltered],
  );
  const isFailureHash = Boolean(withTimeline) && hash === LAST_FAILURE_HASH;
  const selectedRowIndex = useMemo(
    () =>
      linePath
        ? findLineRow(entriesWithoutInput, linePath).index
        : isFailureHash
          ? failureRowIndex
          : -1,
    [linePath, entriesWithoutInput, isFailureHash, failureRowIndex],
  );
  const lineParent =
    lineRow && linePath && lineRow.depth < linePath.length
      ? entriesWithoutInputUnfiltered[lineRow.index]?.entry
      : undefined;
  const lineChildId = isTargetInvocationEntry(lineParent)
    ? lineParent.invocationId
    : undefined;
  const isLineCollapsed = Boolean(
    lineChildId && !invocationIds.includes(lineChildId),
  );
  const scrolledLocationKey = useRef<string>(undefined);
  useEffect(() => {
    if (
      !lineChildId ||
      !isLineCollapsed ||
      scrolledLocationKey.current === locationKey
    ) {
      return;
    }
    setInvocationIds((ids) =>
      ids.includes(lineChildId) ? ids : [...ids, lineChildId],
    );
  }, [lineChildId, isLineCollapsed, locationKey]);
  const clickedLineHash = useRef<string>(undefined);
  const onLineClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      event.preventDefault();
      clickedLineHash.current = event.currentTarget.hash;
      navigate(
        { pathname, search, hash: event.currentTarget.hash },
        { replace: true, preventScrollReset: true },
      );
    },
    [navigate, pathname, search],
  );

  useEffect(() => {
    if (!withTimeline || scrolledLocationKey.current === locationKey) {
      return;
    }
    if (hash && hash === clickedLineHash.current) {
      clickedLineHash.current = undefined;
      scrolledLocationKey.current = locationKey;
      return;
    }
    if (
      (linePath || isFailureHash) &&
      (isLineCollapsed || invocationIds.some((id) => isPending[id]))
    ) {
      return;
    }
    const row = virtualizer.measurementsCache[selectedRowIndex];
    const list = entriesListRef.current;
    if (!list) {
      return;
    }
    if (!row) {
      if (journalAndInvocationData) {
        scrolledLocationKey.current = locationKey;
      }
      return;
    }
    return scrollAfterJournalLayout(
      list,
      row.start - scrollMargin + row.size / 2,
      'center',
      () => {
        scrolledLocationKey.current = locationKey;
      },
    );
  }, [
    withTimeline,
    hash,
    locationKey,
    linePath,
    isFailureHash,
    isLineCollapsed,
    selectedRowIndex,
    invocationIds,
    isPending,
    virtualizer,
    scrollMargin,
    journalAndInvocationData,
  ]);

  const focusRowIndex = useMemo(
    () =>
      focusInvocationId
        ? entriesWithoutInput.findIndex(
            (entry) => entry.invocationId === focusInvocationId,
          )
        : -1,
    [focusInvocationId, entriesWithoutInput],
  );
  const focusedInvocation = focusInvocationId
    ? data[focusInvocationId]
    : undefined;

  const hasDecidedFocusViewport = useRef(false);
  const pendingUrlExpandIds = useRef(invocationIds.slice(1));
  useEffect(() => {
    if (pendingUrlExpandIds.current.length === 0) {
      return;
    }
    const unreachableIds = getExpandIdsToDrop({
      expandIds: pendingUrlExpandIds.current,
      invocationIds,
      rootId: invocationId,
      isLoaded: (id) => Boolean(data[id]),
      isPending: (id) => Boolean(isPending[id]),
      shownIds: shownInvocationIds,
    });
    if (!unreachableIds) {
      return;
    }
    pendingUrlExpandIds.current = [];
    if (unreachableIds.length > 0) {
      setInvocationIds((ids) =>
        ids.filter((id) => !unreachableIds.includes(id)),
      );
    }
  }, [invocationId, invocationIds, isPending, data, shownInvocationIds]);
  const hasScrolledToFocus = useRef(false);
  useEffect(() => {
    const row = virtualizer.measurementsCache[focusRowIndex];
    const list = entriesListRef.current;
    if ((linePath || isFailureHash) && !hasScrolledToFocus.current) {
      hasScrolledToFocus.current = true;
      return;
    }
    if (!withTimeline || hasScrolledToFocus.current || !row || !list) {
      return;
    }
    return scrollAfterJournalLayout(
      list,
      row.start - scrollMargin,
      'focus',
      () => {
        hasScrolledToFocus.current = true;
      },
    );
  }, [
    withTimeline,
    focusRowIndex,
    virtualizer,
    scrollMargin,
    linePath,
    isFailureHash,
  ]);
  const rowCenter = (index: number) => {
    const row = virtualizer.measurementsCache[index];
    return row ? row.start - scrollMargin + row.size / 2 : index * 36;
  };
  const scrollToProblemRow = (target: number) => {
    if (target === INPUT_ROW) {
      journalProblems.selectProblem(INPUT_ROW);
      return;
    }
    const list = entriesListRef.current;
    if (!list) {
      return;
    }
    journalProblems.selectProblem(target);
    const listRect = list.getBoundingClientRect();
    const row = virtualizer.measurementsCache[target];
    const rowTop =
      listRect.top + (row ? row.start - scrollMargin : target * 36);
    const rowBottom = rowTop + (row?.size ?? 36);
    const { top, bottom, center } = journalScrollBounds(list);
    if (rowTop >= top && rowBottom <= bottom) {
      return;
    }
    window.scrollTo({
      top: listRect.top + window.scrollY + rowCenter(target) - center,
    });
  };
  const goToProblem = (direction: 1 | -1) => {
    const list = entriesListRef.current;
    if (!list || shownProblemRows.length === 0) {
      return;
    }
    const listTop = list.getBoundingClientRect().top + window.scrollY;
    let target: number | undefined;
    if (activeProblemPosition >= 0) {
      target =
        shownProblemRows[
          (activeProblemPosition + direction + shownProblemRows.length) %
            shownProblemRows.length
        ];
    } else {
      const center =
        window.scrollY + journalScrollBounds(list).center - listTop;
      target =
        direction === 1
          ? (shownProblemRows.find((index) => rowCenter(index) > center + 1) ??
            shownProblemRows[0])
          : (shownProblemRows.findLast(
              (index) => rowCenter(index) < center - 1,
            ) ?? shownProblemRows.at(-1));
    }
    if (target === undefined) {
      return;
    }
    scrollToProblemRow(target);
  };
  const goToProblemRef = useRef(goToProblem);
  useLayoutEffect(() => {
    goToProblemRef.current = goToProblem;
  });
  const goToPreviousProblem = useCallback(() => goToProblemRef.current(-1), []);
  const goToNextProblem = useCallback(() => goToProblemRef.current(1), []);
  const eventRelatedInvocationIds = useMemo(
    () =>
      getEventRelatedInvocationIds(journalAndInvocationData?.journal?.entries),
    [journalAndInvocationData],
  );
  const referencedInvocationIds = isUserScrolling
    ? []
    : [
        ...new Set([
          ...getReferencedInvocationIds(
            withTimeline
              ? entriesWithoutInput.slice(
                  Math.max(0, (virtualizer.range?.startIndex ?? 0) - 24),
                  (virtualizer.range?.endIndex ?? -1) + 25,
                )
              : entriesWithoutInput,
          ),
          ...eventRelatedInvocationIds,
        ]),
      ];
  const {
    data: referencedInvocationStatuses,
    isError: isReferencedInvocationStatusesError,
    dataUpdatedAt: referencedInvocationStatusesUpdatedAt,
  } = useWarmInvocationStatusDetails(referencedInvocationIds, invocationId, {
    refetchOnMount: true,
    staleTime: 0,
    refetchInterval(query) {
      if (
        isLive &&
        !isUserScrollingRef.current &&
        hasNonCompletedReferencedInvocations(
          referencedInvocationIds,
          query.state.data?.invocations,
        )
      ) {
        return 1000;
      }

      return false;
    },
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });

  if (invocationApiError && showApiError && !journalAndInvocationData) {
    return (
      <ContentPanelSection>
        <div className="px-2">
          <ErrorBanner error={invocationApiError} className="flex-none" />
        </div>
      </ContentPanelSection>
    );
  }

  if (isPending[invocationId]) {
    const loading = (
      <div className="flex items-center gap-1.5 px-4 py-2 text-sm text-muted">
        <Spinner size="md" />
        Loading…
      </div>
    );
    return withTimeline ? (
      <ContentPanelSection>{loading}</ContentPanelSection>
    ) : (
      <div className={className}>{loading}</div>
    );
  }

  if (!journalAndInvocationData) {
    return null;
  }

  const typedInputEntry = inputEntry as
    | Extract<JournalEntryV2, { type?: 'Input'; category?: 'command' }>
    | undefined;

  return (
    <JournalAttemptsProvider value={attemptsContext}>
      <PortalProvider>
        {journalProblems.childCheck.invocationIds.length > 0 && (
          <ProblemChildCheck
            invocationIds={journalProblems.childCheck.invocationIds}
            referenceInvocationId={invocationId}
            isLive={isLive}
            isScrolling={isUserScrolling}
            onProgress={journalProblems.childCheck.onProgress}
          />
        )}
        <TimelineEngineProvider
          actualStart={start}
          actualEnd={warp.toTimeline(end)}
          authoritativeNowMs={warp.toTimeline(latestDataUpdatedAt)}
          areAllCompleted={areAllInvocationsCompleted}
          isNowPaused={isIdleNow}
          rangeKey={rangeKey}
          isLiveEnabled={isLive}
          containerWidthPx={containerWidthPx}
        >
          {withTimeline && focusRowIndex >= 0 && (
            <FocusedInvocationViewport
              decidedRef={hasDecidedFocusViewport}
              start={toTimelineTime(warp, focusedInvocation?.created_at)}
              end={toTimelineTime(warp, focusedInvocation?.completed_at)}
            />
          )}
          <TimelineEngineJournalBridge
            invocationIds={invocationIds}
            addInvocationId={addInvocationId}
            removeInvocationId={removeInvocationId}
            start={start}
            end={end}
            dataUpdatedAt={snapshotAt}
            isPending={isPending}
            error={apiError}
            nestingHosts={nestingHosts}
            areAllInvocationsCompleted={areAllInvocationsCompleted}
            isLive={isLive}
            detail={detail}
            isFit={withTimeline}
            referenceInvocationId={invocationId}
            warp={warp}
            toggleGap={toggleGap}
            isAnimating={isAnimating}
          >
            <SnapshotTimeProvider lastSnapshot={snapshotAt}>
              <Suspense
                fallback={
                  <ContentPanelSection>
                    <div className="flex items-center gap-1.5 p-4 text-sm text-muted">
                      <Spinner size="md" />
                      Loading…
                    </div>
                  </ContentPanelSection>
                }
              >
                {withTimeline && (
                  <ContentPanelToolbar className="relative max-md:flex-wrap">
                    <JournalProblemsBar
                      isProblemsOnly={journalProblems.isProblemsOnly}
                      onModeChange={journalProblems.setProblemsOnly}
                      problemTotal={journalProblems.problemTotal}
                      problemStats={journalProblems.problemStats}
                      find={journalProblems.findText}
                      onFindChange={journalProblems.setFindText}
                      matchCount={journalProblems.matchCount}
                      navigableTotal={shownProblemRows.length}
                      announcement={journalProblems.announcement}
                      checkProgress={journalProblems.childCheck.progress}
                      checkLimit={journalProblems.childCheck.limit}
                      onPrevious={goToPreviousProblem}
                      onNext={goToNextProblem}
                    />
                    <div className="z-10 ml-auto flex flex-row items-center justify-end gap-1 self-end rounded-lg bg-linear-to-l from-canvas via-canvas to-canvas/5 md:pl-10">
                      <JournalDetailToggle
                        availableCategories={journalDetail.availableCategories}
                        selectedCategories={journalDetail.selectedCategories}
                        isCompact={journalDetail.isCompact}
                        onCompact={journalDetail.setCompact}
                        onDetailed={journalDetail.setDetailed}
                        onChange={journalDetail.setSelection}
                      />
                      <ZoomControlsPortalTarget className="hidden md:flex" />
                      {breakCount > 0 && (
                        <CollapseIdleTimeToggle
                          className="hidden md:flex"
                          isCollapsed={collapseIdleTime}
                          breaks={breakCount}
                          onChange={setCollapseIdleTime}
                        />
                      )}
                      <ReturnToLiveButton
                        areAllCompleted={areAllInvocationsCompleted}
                        isLive={isLive}
                        setIsLive={setIsLive}
                      />
                      {areAllInvocationsCompleted && (
                        <HoverTooltip content="Refresh">
                          <Button
                            aria-label="Refresh"
                            variant="icon"
                            onClick={refetch}
                          >
                            <Icon name={IconName.Retry} size="md" />
                          </Button>
                        </HoverTooltip>
                      )}
                      {showIntrospection && (
                        <HoverTooltip content="Introspect">
                          <Link
                            variant="icon"
                            aria-label="Introspect"
                            href={`${baseUrl}/introspection?query=${encodeURIComponent(introspectionQuery)}`}
                            target="_blank"
                          >
                            <Icon name={IconName.ScanSearch} size="md" />
                          </Link>
                        </HoverTooltip>
                      )}
                    </div>
                  </ContentPanelToolbar>
                )}
                {withTimeline && (
                  <ContentPanelHeader className="font-mono text-0.5xs">
                    <div
                      ref={split.headerRef}
                      className="relative h-9 w-full"
                      data-journal-header
                    >
                      <div className="pointer-events-none absolute inset-0 z-30 hidden md:block">
                        <div
                          className={splitTimelineOverlay({
                            className: 'h-full',
                          })}
                          data-journal-timeline-start
                        >
                          <StartDateTimeUnit start={start} />
                        </div>
                      </div>
                      <div
                        className={splitColumns({
                          className: 'h-full w-full md:grid',
                        })}
                      >
                        <div
                          className={inputHeaderStyles({
                            isActive: journalProblems.isInputActive,
                          })}
                        >
                          <Input
                            problemTone={journalProblems.inputTone}
                            entry={typedInputEntry}
                            invocation={data?.[invocationId]}
                          />
                          {!detail.hidden && (
                            <HiddenEntriesChip
                              count={hiddenEntriesCount}
                              className="mt-0.5 mr-2 ml-auto"
                            />
                          )}
                        </div>
                        <div
                          ref={containerWidthRef}
                          className="relative hidden min-w-0 md:block"
                        >
                          <div className="relative h-full overflow-hidden rounded-tr-2xl">
                            <LifeCycleProgress
                              className="h-9 px-2"
                              invocation={journalAndInvocationData}
                              createdEvent={
                                lifecycleDataByInvocation.get(invocationId)
                                  ?.createdEvent
                              }
                              lifeCycleEntries={
                                lifecycleDataByInvocation.get(invocationId)
                                  ?.lifeCycleEntries ?? []
                              }
                            />
                            <ViewportSelectorPortalTarget className="absolute inset-x-0 inset-y-0 z-10 my-auto h-6" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </ContentPanelHeader>
                )}
                {withTimeline ? (
                  <div
                    ref={journalEndRef}
                    className="relative flex min-h-0 flex-1 flex-col"
                  >
                    {isJournalEmpty ? (
                      <JournalPurgedMessage />
                    ) : (
                      <div className="relative isolate flex min-h-0 flex-1 flex-col font-mono text-0.5xs">
                        <div
                          ref={split.bodyRef}
                          className={splitColumns({
                            className:
                              'relative grid min-h-full flex-1 grid-cols-1',
                          })}
                        >
                          {/* Left panel */}
                          <div
                            data-panel
                            id={entriesPanelId}
                            className="z-[2] grid min-w-0"
                            style={{
                              marginBottom: JOURNAL_BOTTOM_PADDING_PX,
                              minHeight: totalSize,
                              gridTemplateColumns: '1fr',
                              gridTemplateRows: '1fr',
                            }}
                          >
                            {/* Content */}
                            <ContentPanelSection
                              className="z-[2] col-start-1 row-start-1 min-w-0 md:border-r"
                              style={{ minHeight: totalSize }}
                            >
                              <JournalInvocationProvider
                                invocation={journalAndInvocationData}
                                failureCommandIndex={failureCommandIndex}
                              >
                                <VirtualizedEntries
                                  ref={entriesListCallbackRef}
                                  virtualItems={virtualItems}
                                  scrollMargin={scrollMargin}
                                  totalSize={totalSize}
                                  entriesWithoutInput={entriesWithoutInput}
                                  scrolling={virtualizer.isScrolling}
                                  data={data}
                                  failureRow={failureRow}
                                  focusInvocationId={focusInvocationId}
                                  activeRowIndex={activeProblemIndex}
                                  selectedRowIndex={selectedRowIndex}
                                  lineHrefBase={lineHrefBase}
                                  onLineClick={onLineClick}
                                  problemTones={journalProblems.problemTones}
                                  pastRetries={journalProblems.pastRetries}
                                  onToggleRetries={
                                    journalProblems.toggleRetryRow
                                  }
                                  isRetryRowExpanded={
                                    journalProblems.isRetryRowExpanded
                                  }
                                  isFit={withTimeline}
                                />
                              </JournalInvocationProvider>
                              {journalAndInvocationData && (
                                <div className="flex items-center gap-1.5 px-6 py-2 font-sans text-xs text-muted">
                                  <Retention
                                    invocation={journalAndInvocationData}
                                    type="journal"
                                    prefixForCompletion="retention "
                                    prefixForInProgress="retained "
                                  />
                                </div>
                              )}
                            </ContentPanelSection>
                          </div>
                          <JournalSplitSeparator
                            ref={split.separatorRef}
                            split={split}
                            controls={entriesPanelId}
                          />
                          {/* Right panel - grid container for overlapping Units */}
                          <div
                            data-panel
                            className="relative hidden min-w-0 bg-tint-subtle md:grid"
                            style={{
                              minHeight: totalSize,
                              gridTemplateColumns: '1fr',
                              gridTemplateRows: '1fr',
                            }}
                          >
                            {/* Sticky Units - limited to viewport height */}
                            <UnitsPortalTarget className="pointer-events-none sticky top-[var(--cp-content-top,0px)] z-10 col-start-1 row-start-1 mt-[var(--cp-section-pt,0px)] h-[calc(100%-var(--cp-section-pt,0px))] max-h-[calc(100vh-var(--cp-content-top,0px))] overflow-hidden [--timeline-units-header-offset:0rem]" />

                            {/* Scrollable timeline content with Units overlay */}
                            <ContentPanelSection
                              className="relative z-[2] col-start-1 row-start-1 h-full"
                              style={{ minHeight: totalSize }}
                              fadeClassName="from-muted"
                            >
                              <ScrollableTimeline
                                cancelEvent={
                                  lifecycleDataByInvocation.get(invocationId)
                                    ?.cancelEvent
                                }
                              >
                                <SegmentWidthProvider>
                                  <VirtualizedTimeline
                                    virtualItems={virtualItems}
                                    scrollMargin={scrollMargin}
                                    totalSize={totalSize}
                                    entriesWithoutInput={entriesWithoutInput}
                                    scrolling={virtualizer.isScrolling}
                                    data={data}
                                    relatedEntriesByInvocation={
                                      relatedEntriesByInvocation
                                    }
                                    referencedInvocations={
                                      referencedInvocationStatuses?.invocations
                                    }
                                    isReferencedInvocationsError={
                                      isReferencedInvocationStatusesError
                                    }
                                    focusInvocationId={focusInvocationId}
                                    activeRowIndex={activeProblemIndex}
                                    selectedRowIndex={selectedRowIndex}
                                    childNow={
                                      referencedInvocationStatusesUpdatedAt
                                    }
                                    shownInvocationIds={shownInvocationIds}
                                  />
                                </SegmentWidthProvider>
                              </ScrollableTimeline>
                            </ContentPanelSection>
                          </div>
                        </div>
                      </div>
                    )}
                    <div
                      data-last-failure-fallback
                      aria-hidden
                      className="h-0"
                    />
                    <JournalFollow
                      journalRef={journalEndRef}
                      onFollowingChange={setIsFollowing}
                      isEnabled={
                        isLive &&
                        !areAllInvocationsCompleted &&
                        !isJournalEmpty &&
                        !journalProblems.isProblemsOnly &&
                        !journalProblems.findText.trim()
                      }
                      isComplete={areAllInvocationsCompleted}
                      contentSize={totalSize}
                      entryCount={rootCommandCount}
                    />
                  </div>
                ) : (
                  <div className={className}>
                    <ContentPanelHeader className="rounded-tl-2xl rounded-bl-2xl">
                      <Input
                        entry={typedInputEntry}
                        invocation={data?.[invocationId]}
                      />
                    </ContentPanelHeader>
                    {entriesWithoutInput.map(
                      (
                        {
                          invocationId: entryInvocationId,
                          entry,
                          depth,
                          isInStep,
                          parentCommand,
                        },
                        index,
                      ) => {
                        const invocation = data?.[entryInvocationId];
                        return (
                          <ErrorBoundary
                            entry={entry}
                            className="h-9"
                            key={rowKeys[index]}
                          >
                            <Entry
                              invocation={invocation}
                              entry={entry}
                              depth={depth}
                              nextDepth={entriesWithoutInput[index + 1]?.depth}
                              isInStep={isInStep}
                              parentCommand={parentCommand}
                            />
                          </ErrorBoundary>
                        );
                      },
                    )}
                    {hasMoreEntries && (
                      <Link
                        variant="icon"
                        href={`${baseUrl}/invocations/${invocationId}`}
                        className="flex items-center justify-center gap-1 py-3 text-xs text-accent hover:text-accent-strong"
                      >
                        View all entries
                        <Icon name={IconName.ChevronRight} size="xs" />
                      </Link>
                    )}
                    <div
                      data-last-failure-fallback
                      aria-hidden
                      className="h-0"
                    />
                  </div>
                )}
              </Suspense>
            </SnapshotTimeProvider>
          </TimelineEngineJournalBridge>
        </TimelineEngineProvider>
      </PortalProvider>
    </JournalAttemptsProvider>
  );
}

function getTime(date?: string) {
  return date ? new Date(date).getTime() : undefined;
}

const warpingStyles = tv({
  base: 'contents',
  variants: {
    isAnimating: {
      true: '**:transition-none',
      false: '',
    },
  },
});

function toTimelineTime(warp: TimelineWarp, date?: string) {
  const time = getTime(date);
  return time === undefined ? undefined : warp.toTimeline(time);
}

function FocusedInvocationViewport({
  decidedRef,
  start,
  end,
}: {
  decidedRef: RefObject<boolean>;
  start?: number;
  end?: number;
}) {
  const { setViewport, coordinateStart, actualDuration } =
    useTimelineEngineContext();
  const rangeEnd = coordinateStart + actualDuration;

  useEffect(() => {
    if (decidedRef.current) {
      return;
    }
    decidedRef.current = true;
    const viewport = getFocusViewport({
      start,
      end,
      rangeStart: coordinateStart,
      rangeEnd,
    });
    if (viewport) {
      setViewport(viewport.start, viewport.end);
    }
  }, [decidedRef, setViewport, coordinateStart, rangeEnd, start, end]);

  return null;
}

function TimelineEngineJournalBridge({
  invocationIds,
  addInvocationId,
  removeInvocationId,
  start,
  end,
  dataUpdatedAt,
  isPending,
  error,
  nestingHosts,
  areAllInvocationsCompleted,
  isLive,
  detail,
  isFit,
  referenceInvocationId,
  warp,
  toggleGap,
  isAnimating,
  children,
}: {
  invocationIds: string[];
  addInvocationId: (id: string, attemptKey?: string) => void;
  removeInvocationId: (id: string) => void;
  start: number;
  end: number;
  dataUpdatedAt: number;
  isPending: Record<string, boolean | undefined>;
  error?: Record<string, Error | null | undefined>;
  nestingHosts: ReadonlyMap<string, string>;
  areAllInvocationsCompleted: boolean;
  isLive: boolean;
  detail: JournalDetail;
  isFit: boolean;
  referenceInvocationId: string;
  warp: TimelineWarp;
  toggleGap: (gapStarts: number[]) => void;
  isAnimating: boolean;
  children: React.ReactNode;
}) {
  useViewportThroughWarp(warp);
  return (
    <JournalContextProvider
      invocationIds={invocationIds}
      addInvocationId={addInvocationId}
      removeInvocationId={removeInvocationId}
      start={start}
      end={Math.max(end, start + 1)}
      dataUpdatedAt={dataUpdatedAt}
      isPending={isPending}
      error={error}
      nestingHosts={nestingHosts}
      isLive={!areAllInvocationsCompleted && isLive}
      detail={detail}
      isFit={isFit}
      referenceInvocationId={referenceInvocationId}
      warp={warp}
    >
      <IdleGapActionsProvider toggleGap={toggleGap}>
        <ServiceCatalogProvider>
          <div className={warpingStyles({ isAnimating })}>{children}</div>
        </ServiceCatalogProvider>
      </IdleGapActionsProvider>
    </JournalContextProvider>
  );
}

function useViewportThroughWarp(warp: TimelineWarp) {
  const {
    mode,
    isFullTrace,
    viewportStart,
    viewportEnd,
    coordinateStart,
    actualDuration,
    isStickyToLatestEdge,
    moveViewport,
  } = useTimelineEngineContext();
  const rangeEnd = coordinateStart + actualDuration;
  const previous = useRef({
    warp,
    mode,
    isFullTrace,
    viewportStart,
    viewportEnd,
    rangeEnd,
    isStickyToLatestEdge,
  });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = {
      warp,
      mode,
      isFullTrace,
      viewportStart,
      viewportEnd,
      rangeEnd,
      isStickyToLatestEdge,
    };
    if (
      before.warp === warp ||
      before.mode === 'live-follow' ||
      (before.mode === 'inspect' && before.isStickyToLatestEdge)
    ) {
      return;
    }
    if (before.isFullTrace) {
      moveViewport(coordinateStart, rangeEnd);
      return;
    }
    const start = warp.toTimeline(before.warp.toTime(before.viewportStart));
    const end = warp.toTimeline(before.warp.toTime(before.viewportEnd));
    const overflow = Math.max(0, end - rangeEnd);
    moveViewport(Math.max(coordinateStart, start - overflow), end - overflow);
  }, [
    warp,
    mode,
    isFullTrace,
    viewportStart,
    viewportEnd,
    coordinateStart,
    rangeEnd,
    isStickyToLatestEdge,
    moveViewport,
  ]);
}

function ReturnToLiveButton({
  areAllCompleted,
  isLive,
  setIsLive,
}: {
  areAllCompleted: boolean;
  isLive: boolean;
  setIsLive: Dispatch<React.SetStateAction<boolean>>;
}) {
  const engine = useTimelineEngineContext();
  const { warp } = useJournalTimelineContext();
  const liveEdge = engine.coordinateStart + engine.actualDuration;
  const lagMs = Math.max(
    0,
    warp.toTime(liveEdge) - warp.toTime(engine.viewportEnd),
  );
  const isAtLiveEdge = lagMs <= LIVE_EDGE_THRESHOLD_MS;
  const lagLabel = `-${formatDurations(getDuration(Math.round(lagMs)))}`;

  if (areAllCompleted) return null;

  if (!isLive) {
    return (
      <Button
        variant="icon"
        className={liveStyles({ isLive: false })}
        onClick={() => setIsLive(true)}
      >
        <div className="">Live</div>
        <Icon name={IconName.Play} size="2xs" className="mb-px fill-current" />
      </Button>
    );
  }

  if (engine.mode !== 'live-follow' && !isAtLiveEdge) {
    return (
      <Button
        variant="icon"
        className={liveStyles({ isLive: true, className: 'normal-case' })}
        onClick={() => {
          engine.returnToLive();
          setIsLive(true);
        }}
      >
        <div className="w-[8ch] text-right font-mono tabular-nums">
          {lagLabel}
        </div>
        <StatusDot intent="info" pulse className="mb-0.5" />
      </Button>
    );
  }

  return (
    <Button
      variant="icon"
      className={liveStyles({ isLive: true })}
      onClick={() => setIsLive(false)}
    >
      <div className="">Live</div>
      <StatusDot intent="info" pulse className="mb-0.5" />
    </Button>
  );
}

type RenderRow = (slot: RowSlot) => ReactNode;

function journalRowProps({ measure, touch }: RowSlot['handle']) {
  return {
    ref: measure,
    onPointerDownCapture: touch,
    onFocusCapture: touch,
    onPointerOverCapture: touch,
    onMouseOverCapture: touch,
    onClickCapture: touch,
  };
}

const JournalRow = memo(function JournalRow({
  slot,
  renderRow,
}: {
  slot: RowSlot;
  renderRow: RenderRow;
}) {
  return renderRow(slot);
});

function JournalRows({
  items,
  renderRow,
  entries,
  scrolling,
}: {
  items: VirtualItem[];
  renderRow: RenderRow;
  entries: CombinedJournalEntry[];
  scrolling: boolean;
}) {
  const slots = useRecycledRows({
    items,
    source: entries,
    scrolling,
    group: (item) => getRowGroup(entries[item.index]),
  });
  return slots?.map((slot) => (
    <JournalRow key={slot.id} slot={slot} renderRow={renderRow} />
  ));
}

const VirtualizedEntries = memo(function VirtualizedEntries({
  ref,
  virtualItems,
  scrollMargin,
  totalSize,
  entriesWithoutInput,
  scrolling,
  data,
  failureRow,
  focusInvocationId,
  activeRowIndex,
  selectedRowIndex,
  lineHrefBase,
  onLineClick,
  problemTones,
  pastRetries,
  onToggleRetries,
  isRetryRowExpanded,
  isFit,
}: {
  ref: RefCallback<HTMLDivElement>;
  virtualItems: VirtualItem[];
  scrollMargin: number;
  totalSize: number;
  entriesWithoutInput: CombinedJournalEntry[];
  scrolling: boolean;
  data?: ReturnType<typeof useGetInvocationsJournalWithInvocationsV2>['data'];
  failureRow?: VirtualItem;
  focusInvocationId?: string;
  activeRowIndex?: number;
  selectedRowIndex: number;
  lineHrefBase: string;
  onLineClick: (event: MouseEvent<HTMLAnchorElement>) => void;
  problemTones?: ReadonlyMap<string, ProblemTone>;
  pastRetries?: ReadonlyMap<string, PastRetries>;
  onToggleRetries: (row: CombinedJournalEntry) => void;
  isRetryRowExpanded: (key: string) => boolean;
  isFit: boolean;
}) {
  const renderRow = useCallback(
    ({ item: virtualItem, handle }: RowSlot) => {
      const combinedEntry = entriesWithoutInput[virtualItem.index];
      if (!combinedEntry) return null;
      const {
        invocationId: entryInvocationId,
        entry,
        depth,
        isInStep,
        parentCommand,
      } = combinedEntry;
      const invocation = data?.[entryInvocationId];
      const retries = pastRetries
        ? getPastRetries(combinedEntry, pastRetries)
        : undefined;
      const linePath = getRowLinePath(combinedEntry);

      return (
        <div
          {...journalRowProps(handle)}
          className={virtualRowStyles({
            isFocused:
              entryInvocationId === focusInvocationId ||
              virtualItem.index === activeRowIndex ||
              virtualItem.index === selectedRowIndex,
          })}
          style={{
            position: 'absolute',
            top: virtualItem.start - scrollMargin,
            left: 0,
            width: '100%',
            height: virtualItem.size,
          }}
        >
          <ErrorBoundary
            onError={handle.touch}
            entry={entry}
            className="sticky top-[var(--cp-content-top,0px)] h-9"
          >
            <Entry
              invocation={invocation}
              entry={entry}
              depth={depth}
              nextDepth={entriesWithoutInput[virtualItem.index + 1]?.depth}
              isInStep={isInStep}
              parentCommand={parentCommand}
              problemTone={problemTones?.get(
                getProblemRowKey(combinedEntry) ?? '',
              )}
              lineHref={linePath && `${lineHrefBase}${getLineHash(linePath)}`}
              isLineSelected={virtualItem.index === selectedRowIndex}
              onLineClick={onLineClick}
              trailing={
                retries && (
                  <PastRetriesBadge
                    retries={retries}
                    hasFailed={entry?.resultType === 'failure'}
                    isExpanded={isRetryRowExpanded(
                      getRetryKey(combinedEntry) ?? '',
                    )}
                    onToggle={() => onToggleRetries(combinedEntry)}
                  />
                )
              }
            />
          </ErrorBoundary>
        </div>
      );
    },
    [
      activeRowIndex,
      selectedRowIndex,
      lineHrefBase,
      onLineClick,
      data,
      entriesWithoutInput,
      focusInvocationId,
      isRetryRowExpanded,
      onToggleRetries,
      pastRetries,
      problemTones,
      scrollMargin,
    ],
  );
  return (
    <div
      ref={ref}
      className={virtualListStyles({ isFit })}
      style={{
        height: totalSize,
        position: 'relative',
      }}
    >
      {failureRow && (
        <div
          data-last-failure-position
          aria-hidden
          className="pointer-events-none absolute inset-x-0"
          style={{
            top: failureRow.start - scrollMargin,
            height: failureRow.size,
          }}
        />
      )}
      <JournalRows
        items={virtualItems}
        renderRow={renderRow}
        entries={entriesWithoutInput}
        scrolling={scrolling}
      />
    </div>
  );
});

const VirtualizedTimeline = memo(function VirtualizedTimeline({
  virtualItems,
  scrollMargin,
  totalSize,
  entriesWithoutInput,
  scrolling,
  data,
  relatedEntriesByInvocation,
  referencedInvocations,
  isReferencedInvocationsError,
  focusInvocationId,
  activeRowIndex,
  selectedRowIndex,
  childNow,
  shownInvocationIds,
}: {
  virtualItems: VirtualItem[];
  scrollMargin: number;
  totalSize: number;
  entriesWithoutInput: CombinedJournalEntry[];
  scrolling: boolean;
  data?: ReturnType<typeof useGetInvocationsJournalWithInvocationsV2>['data'];
  relatedEntriesByInvocation: Map<string, Map<number, JournalEntryV2[]>>;
  referencedInvocations?: Record<
    string,
    components['schemas']['InvocationStatusResult'] | undefined
  >;
  isReferencedInvocationsError?: boolean;
  focusInvocationId?: string;
  activeRowIndex?: number;
  selectedRowIndex: number;
  childNow?: number;
  shownInvocationIds: Set<string>;
}) {
  const renderRow = useCallback(
    ({ item: virtualItem, handle }: RowSlot) => {
      const combinedEntry = entriesWithoutInput[virtualItem.index];
      if (!combinedEntry) return null;
      const { invocationId: entryInvocationId, entry } = combinedEntry;
      const relatedEntries =
        typeof entry?.index === 'number'
          ? relatedEntriesByInvocation.get(entryInvocationId)?.get(entry.index)
          : undefined;
      const targetInvocationId =
        entry?.isPending &&
        isTargetInvocationEntry(entry) &&
        entry.type !== 'OneWayCall'
          ? entry.invocationId
          : undefined;
      const targetInvocation = targetInvocationId
        ? referencedInvocations?.[targetInvocationId]
        : undefined;
      const isTargetInvocationStatusPending =
        Boolean(targetInvocationId) &&
        !targetInvocation &&
        !isReferencedInvocationsError;
      const sendInvocationId = getSendInvocationId(entry);
      const sendChild = sendInvocationId
        ? referencedInvocations?.[sendInvocationId]
        : undefined;
      return (
        <TimelineRow
          handle={handle}
          entry={entry}
          invocation={data?.[entryInvocationId]}
          precomputedRelatedEntries={relatedEntries}
          targetInvocationStatus={targetInvocation?.status}
          isTargetInvocationStatusPending={isTargetInvocationStatusPending}
          sendChild={sendChild}
          childNow={sendChild ? childNow : undefined}
          isSendChildShown={
            sendInvocationId ? shownInvocationIds.has(sendInvocationId) : false
          }
          top={virtualItem.start - scrollMargin}
          height={virtualItem.size}
          isFocused={
            entryInvocationId === focusInvocationId ||
            virtualItem.index === activeRowIndex ||
            virtualItem.index === selectedRowIndex
          }
        />
      );
    },
    [
      activeRowIndex,
      selectedRowIndex,
      childNow,
      data,
      entriesWithoutInput,
      focusInvocationId,
      isReferencedInvocationsError,
      referencedInvocations,
      relatedEntriesByInvocation,
      scrollMargin,
      shownInvocationIds,
    ],
  );
  return (
    <div
      className={virtualTimelineStyles({ scrolling })}
      style={{
        height: totalSize,
        position: 'relative',
      }}
    >
      <JournalRows
        items={virtualItems}
        renderRow={renderRow}
        entries={entriesWithoutInput}
        scrolling={scrolling}
      />
    </div>
  );
});

const TimelineRow = memo(function TimelineRow({
  handle,
  entry,
  invocation,
  precomputedRelatedEntries,
  targetInvocationStatus,
  isTargetInvocationStatusPending,
  sendChild,
  childNow,
  isSendChildShown,
  top,
  height,
  isFocused,
}: {
  handle: RowSlot['handle'];
  entry?: JournalEntryV2;
  invocation?: ReturnType<
    typeof useGetInvocationsJournalWithInvocationsV2
  >['data'][string];
  precomputedRelatedEntries?: JournalEntryV2[];
  targetInvocationStatus?: InvocationStatus;
  isTargetInvocationStatusPending?: boolean;
  sendChild?: SendChild;
  childNow?: number;
  isSendChildShown: boolean;
  top: number;
  height: number;
  isFocused: boolean;
}) {
  const { start } = useJournalTimelineContext();
  const hasSendTrail = drawsSendTrail(
    entry,
    invocation,
    precomputedRelatedEntries,
  );
  const hasProgress = hasEntryProgress(entry, invocation, start, hasSendTrail);
  return (
    <div
      {...journalRowProps(handle)}
      className={virtualRowStyles({ isFocused, hasTimeline: hasProgress })}
      style={{
        position: 'absolute',
        top,
        left: 0,
        width: '100%',
        height,
      }}
    >
      {hasProgress && (
        <>
          <div
            className={timelineBaselineStyles({ isHidden: hasSendTrail })}
            style={TIMELINE_DRAW_WINDOW_INSET}
          />
          <EntryProgress
            onError={handle.touch}
            entry={entry}
            invocation={invocation}
            precomputedRelatedEntries={precomputedRelatedEntries}
            targetInvocationStatus={targetInvocationStatus}
            isTargetInvocationStatusPending={isTargetInvocationStatusPending}
            drawSendTrail={hasSendTrail}
            isSendChildShown={isSendChildShown}
            sendChild={sendChild}
            childNow={childNow}
          />
        </>
      )}
    </div>
  );
});

function JournalPurgedMessage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <Icon name={IconName.Trash} size="lg" tone="subtle" />
      <div className="text-sm font-medium text-secondary">
        Journal was purged
      </div>
      <div className="max-w-md text-xs text-muted">
        Entries for this invocation are no longer available — the journal
        retention has elapsed or it was cleared.
      </div>
    </div>
  );
}

const hiddenEntriesChipStyles = tv({
  base: 'inline-flex shrink-0 cursor-help items-center gap-1 rounded-md bg-tint px-1.5 py-0.5 font-sans text-xs font-normal text-muted tabular-nums',
});

// Compact, passive indicator that some entries are hidden in the current view.
// It is not itself the reveal control — that's the Detailed dropdown. Its
// popover explains the count and, where there is no dropdown (embedded previews
// via `href`), offers a Show link to the full timeline with hidden revealed.
function HiddenEntriesChip({
  count,
  href,
  className,
}: {
  count: number;
  href?: string;
  className?: string;
}) {
  if (count <= 0) {
    return null;
  }

  return (
    <HoverTooltip
      placement="bottom"
      className={className}
      content={
        <div className="flex flex-col items-start gap-1">
          <span>
            {count}{' '}
            {formatPlurals(count, { one: 'entry is', other: 'entries are' })}{' '}
            hidden by the service/handler.
          </span>
          {href ? (
            <Link
              variant="icon"
              href={href}
              className="text-accent-subtle underline hover:text-on-accent"
            >
              Show in detailed view
            </Link>
          ) : (
            <span className="text-subtle">
              Switch to the Detailed view to see them.
            </span>
          )}
        </div>
      }
    >
      <span className={hiddenEntriesChipStyles()}>
        <Icon name={IconName.EyeOff} size="xs" tone="subtle" />
        {count}
      </span>
    </HoverTooltip>
  );
}
