import {
  createContext,
  PropsWithChildren,
  RefObject,
  use,
  useMemo,
} from 'react';
import { COMPACT_DETAIL, type JournalDetail } from './useJournalDetail';
import { LINEAR_WARP, type TimelineWarp } from './timelineWarp';

const JournalEntriesContext = createContext<{
  addInvocationId?: (id: string, attemptKey?: string) => void;
  removeInvocationId?: (id: string) => void;
  detail: JournalDetail;
  disableExpand?: boolean;
  hideOutput?: boolean;
  disableAwaitingHighlight?: boolean;
  isFit?: boolean;
  referenceInvocationId?: string;
}>({
  detail: COMPACT_DETAIL,
});

export { JournalEntriesContext };

const JournalExpansionContext = createContext<{
  invocationIds: string[];
  isPending?: Record<string, boolean | undefined>;
  error?: Record<string, Error | null | undefined>;
  nestingHosts?: ReadonlyMap<string, string>;
}>({
  invocationIds: [],
});

const JournalTimelineContext = createContext<{
  start: number;
  end: number;
  cancelTime?: string;
  dataUpdatedAt: number;
  containerRef?: RefObject<HTMLDivElement | null>;
  isLive: boolean;
  warp: TimelineWarp;
  toFraction: (time: number) => number;
}>({
  start: 0,
  end: 0,
  dataUpdatedAt: 0,
  isLive: false,
  warp: LINEAR_WARP,
  toFraction: () => 0,
});

export function JournalContextProvider({
  invocationIds,
  addInvocationId,
  removeInvocationId,
  children,
  start,
  end,
  dataUpdatedAt,
  cancelTime,
  isPending,
  error,
  nestingHosts,
  containerRef,
  isLive,
  detail,
  isFit,
  referenceInvocationId,
  warp = LINEAR_WARP,
}: PropsWithChildren<{
  invocationIds: string[];
  addInvocationId?: (id: string, attemptKey?: string) => void;
  removeInvocationId?: (id: string) => void;
  start: number;
  end: number;
  cancelTime?: string;
  dataUpdatedAt: number;
  isPending?: Record<string, boolean | undefined>;
  error?: Record<string, Error | null | undefined>;
  nestingHosts?: ReadonlyMap<string, string>;
  containerRef?: RefObject<HTMLDivElement | null>;
  isLive: boolean;
  detail: JournalDetail;
  isFit?: boolean;
  referenceInvocationId?: string;
  warp?: TimelineWarp;
}>) {
  const entriesValue = useMemo(
    () => ({
      addInvocationId,
      removeInvocationId,
      detail,
      isFit,
      referenceInvocationId,
    }),
    [addInvocationId, removeInvocationId, detail, isFit, referenceInvocationId],
  );

  const expansionValue = useMemo(
    () => ({ invocationIds, isPending, error, nestingHosts }),
    [invocationIds, isPending, error, nestingHosts],
  );

  const timelineValue = useMemo(() => {
    const span = Math.max(1, warp.toTimeline(end) - start);
    return {
      start,
      end,
      dataUpdatedAt,
      cancelTime,
      containerRef,
      isLive,
      warp,
      toFraction: (time: number) => (warp.toTimeline(time) - start) / span,
    };
  }, [start, end, dataUpdatedAt, cancelTime, containerRef, isLive, warp]);

  return (
    <JournalEntriesContext.Provider value={entriesValue}>
      <JournalExpansionContext.Provider value={expansionValue}>
        <JournalTimelineContext.Provider value={timelineValue}>
          {children}
        </JournalTimelineContext.Provider>
      </JournalExpansionContext.Provider>
    </JournalEntriesContext.Provider>
  );
}

export function useJournalEntriesContext() {
  return use(JournalEntriesContext);
}

export function useJournalExpansionContext() {
  return use(JournalExpansionContext);
}

export function useJournalTimelineContext() {
  return use(JournalTimelineContext);
}

export function useIsCircularRef(
  calledInvocationId: string | undefined,
  callerInvocationId: string | undefined,
) {
  const { invocationIds } = useJournalExpansionContext();
  if (!calledInvocationId) return false;
  const calledIdx = invocationIds.indexOf(String(calledInvocationId));
  if (calledIdx === -1) return false;
  const callerIdx = invocationIds.indexOf(String(callerInvocationId));
  return calledIdx <= callerIdx;
}
