import {
  memo,
  useCallback,
  useEffect,
  useDeferredValue,
  useMemo,
  useState,
} from 'react';
import { useSearchParams } from 'react-router';
import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import {
  useCachedInvocationStatusDetails,
  useInvocationStatusCheck,
  type InvocationStatusCheckFailure,
  type useGetInvocationsJournalWithInvocationsV2,
} from '@restate/data-access-admin-api-hooks';
import { formatNumber } from '@restate/util-intl';
import {
  addChildProblems,
  filterJournalRows,
  findJournalProblems,
  findOwnPauseOrRetry,
  getChildIdsToCheck,
  getNestedFailureRowKeys,
  getProblemRowKey,
  getProblemTone,
  getRetriedCommands,
  getRetryKey,
  getPausedCommands,
  getProblemStats,
  getRecoveredRows,
  getRetriedTone,
  insertRetryRows,
  SHOW_PARAM,
  SHOW_PROBLEMS,
  isChildProblemStatus,
  type ChildStatuses,
  type PastRetries,
  type ProblemKind,
  type ProblemTone,
} from './problemRows';
import type { CombinedJournalEntry } from './useProcessedJournal';

export const INPUT_ROW = -1;
const CHILD_CHECK_BATCH = 1_000;
const CHILD_CHECK_MAX_PER_REFRESH = 2_000;
const CHILD_CHECK_AUTO_LIMIT = 50_000;
const CHILD_CHECK_BATCH_PAUSE_MS = 100;
const CHILD_CHECK_MIN_INTERVAL_MS = 10_000;
const CHILD_CHECK_MAX_INTERVAL_MS = 20_000;
const CHILD_CHECK_MS_PER_UNFINISHED = 0.5;
const NO_STATUSES: ChildStatuses = {};
const NO_RETRIES = new Map<string, PastRetries>();
const NO_PROBLEMS = {
  kindByRow: new Map<number, ProblemKind>(),
  rowIndexes: [] as number[],
  failedChildRows: new Set<number>(),
};

type JournalData = ReturnType<
  typeof useGetInvocationsJournalWithInvocationsV2
>['data'];

export function getChildCheckInterval(unfinished: number) {
  return Math.min(
    CHILD_CHECK_MAX_INTERVAL_MS,
    CHILD_CHECK_MIN_INTERVAL_MS + unfinished * CHILD_CHECK_MS_PER_UNFINISHED,
  );
}

export function useJournalProblems({
  enabled,
  invocationId,
  data,
  rows,
  inputEntry,
  showErrors,
  failureCommandIndex,
}: {
  enabled: boolean;
  invocationId: string;
  data: JournalData;
  rows: CombinedJournalEntry[];
  inputEntry?: JournalEntryV2;
  showErrors: boolean;
  failureCommandIndex?: number;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const isProblemsOnly =
    enabled && searchParams.get(SHOW_PARAM) === SHOW_PROBLEMS;

  const { data: cachedStatuses } =
    useCachedInvocationStatusDetails(invocationId);
  const childStatuses = cachedStatuses?.invocations ?? NO_STATUSES;

  const completedInvocationIds = useMemo(
    () =>
      new Set(
        Object.entries(data).flatMap(([id, value]) =>
          value?.completed_at ? [id] : [],
        ),
      ),
    [data],
  );
  const entriesByInvocation = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(data).map(([id, value]) => [
          id,
          value?.journal?.entries,
        ]),
      ),
    [data],
  );
  const retriedCommands = useMemo(
    () => (enabled ? getRetriedCommands(entriesByInvocation) : NO_RETRIES),
    [enabled, entriesByInvocation],
  );
  const pausedCommands = useMemo(
    () =>
      enabled
        ? getPausedCommands(
            entriesByInvocation,
            (id) => data[id]?.status === 'paused',
          )
        : undefined,
    [enabled, entriesByInvocation, data],
  );
  const journalProblems = useMemo(
    () =>
      enabled
        ? findJournalProblems(
            rows,
            retriedCommands,
            completedInvocationIds,
            entriesByInvocation,
            pausedCommands,
          )
        : undefined,
    [
      enabled,
      rows,
      retriedCommands,
      completedInvocationIds,
      entriesByInvocation,
      pausedCommands,
    ],
  );
  const problems = useMemo(
    () =>
      journalProblems
        ? addChildProblems(
            journalProblems,
            rows,
            retriedCommands,
            childStatuses,
            completedInvocationIds,
          )
        : NO_PROBLEMS,
    [
      journalProblems,
      rows,
      retriedCommands,
      childStatuses,
      completedInvocationIds,
    ],
  );

  const childIdsToCheck = useMemo(
    () =>
      journalProblems
        ? getChildIdsToCheck(rows, journalProblems.childRowIndexes)
        : [],
    [rows, journalProblems],
  );
  const [isFullCheck, setFullCheck] = useState(isProblemsOnly);
  const checkIds = useMemo(
    () =>
      isFullCheck
        ? childIdsToCheck
        : childIdsToCheck.slice(0, CHILD_CHECK_AUTO_LIMIT),
    [isFullCheck, childIdsToCheck],
  );
  const [checkProgress, setCheckProgress] = useState<{
    checked: number;
    total: number;
    failure?: InvocationStatusCheckFailure;
  }>();
  const updateCheckProgress = useCallback(
    (checked: number, total: number, failure?: InvocationStatusCheckFailure) =>
      setCheckProgress(
        checked < total ? { checked, total, failure } : undefined,
      ),
    [],
  );

  const status = data[invocationId]?.status;
  const ownFailureEntry = useMemo(
    () =>
      enabled && (status === 'paused' || status === 'backing-off')
        ? findOwnPauseOrRetry(
            data[invocationId]?.journal?.entries,
            failureCommandIndex,
          )
        : undefined,
    [enabled, status, data, invocationId, failureCommandIndex],
  );
  const hasInputProblem =
    enabled &&
    Boolean(
      inputEntry?.isRetrying ||
      journalProblems?.unmatchedRetryInvocations.has(invocationId) ||
      ownFailureEntry,
    );
  const isInputRecovered =
    hasInputProblem && !inputEntry?.isRetrying && !isChildProblemStatus(status);
  const invocationTone: ProblemTone | undefined = hasInputProblem
    ? isInputRecovered
      ? 'neutral'
      : completedInvocationIds.has(invocationId)
        ? 'unrecovered'
        : 'warning'
    : undefined;
  const invocationProblemRow = useMemo(() => {
    if (!ownFailureEntry) {
      return undefined;
    }
    const index = rows.findLastIndex((row) => row.entry === ownFailureEntry);
    return index === -1 ? undefined : index;
  }, [ownFailureEntry, rows]);
  const nestedFailureRowKeys = useMemo(
    () => (enabled ? getNestedFailureRowKeys(data, invocationId) : []),
    [enabled, data, invocationId],
  );

  const [findText, setFindText] = useState('');
  const query = useDeferredValue(findText.trim().toLowerCase());
  const filtered = useMemo(
    () =>
      isProblemsOnly || query
        ? filterJournalRows(
            rows,
            {
              problemsOnly: isProblemsOnly,
              query,
              pastRetries: showErrors ? undefined : retriedCommands,
              invocationProblemRow,
            },
            problems.kindByRow,
          )
        : undefined,
    [
      isProblemsOnly,
      query,
      rows,
      problems,
      showErrors,
      retriedCommands,
      invocationProblemRow,
    ],
  );
  const filteredRows = filtered?.rows ?? rows;

  const [expandedRetries, setExpandedRetries] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const isRetryRowExpanded = useCallback(
    (key: string) => expandedRetries.has(key),
    [expandedRetries],
  );
  const toggleRetryRow = useCallback((row: CombinedJournalEntry) => {
    const key = getRetryKey(row);
    if (!key) {
      return;
    }
    setExpandedRetries((previous) => {
      const next = new Set(previous);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);
  const entries = useMemo(
    () =>
      enabled && !showErrors && expandedRetries.size > 0
        ? insertRetryRows(filteredRows, retriedCommands, isRetryRowExpanded)
        : filteredRows,
    [
      enabled,
      showErrors,
      expandedRetries.size,
      filteredRows,
      retriedCommands,
      isRetryRowExpanded,
    ],
  );

  const [activeProblemKey, setActiveProblemKey] = useState<string>();
  const [announcement, setAnnouncement] = useState('');
  const setProblemsOnly = useCallback(
    (problemsOnly: boolean) => {
      if (problemsOnly === isProblemsOnly) {
        return;
      }
      setActiveProblemKey(undefined);
      if (problemsOnly) {
        setFullCheck(true);
      }
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (problemsOnly) {
            next.set(SHOW_PARAM, SHOW_PROBLEMS);
          } else {
            next.delete(SHOW_PARAM);
          }
          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [isProblemsOnly, setSearchParams],
  );

  const recoveredRows = useMemo(
    () =>
      getRecoveredRows(
        problems.kindByRow,
        rows,
        retriedCommands,
        completedInvocationIds,
        journalProblems,
      ),
    [problems, rows, retriedCommands, completedInvocationIds, journalProblems],
  );

  const problemTones = useMemo(() => {
    if (!enabled) {
      return undefined;
    }
    const tones = new Map<string, ProblemTone>();
    problems.kindByRow.forEach((kind, index) => {
      const key = getProblemRowKey(rows[index]);
      const tone =
        kind === 'children'
          ? problems.failedChildRows.has(index)
            ? 'danger'
            : 'warning'
          : kind === 'retried'
            ? getRetriedTone(
                rows[index],
                recoveredRows.has(index),
                completedInvocationIds,
              )
            : getProblemTone(kind, undefined, NO_STATUSES);
      if (key) {
        tones.set(key, tone);
      }
    });
    const invocationRowKey =
      invocationProblemRow === undefined
        ? undefined
        : getProblemRowKey(rows[invocationProblemRow]);
    if (invocationRowKey && invocationTone) {
      tones.set(invocationRowKey, invocationTone);
    }
    for (const key of nestedFailureRowKeys) {
      tones.set(key, 'warning');
    }
    return tones;
  }, [
    enabled,
    problems,
    rows,
    recoveredRows,
    completedInvocationIds,
    invocationProblemRow,
    invocationTone,
    nestedFailureRowKeys,
  ]);

  const inputKey = `${invocationId}:input`;
  const navigableRows = useMemo(() => {
    const rowIndexes =
      invocationProblemRow === undefined
        ? problems.rowIndexes
        : [...problems.rowIndexes, invocationProblemRow].sort((a, b) => a - b);
    const keys = new Set(
      rowIndexes.map((index) => getProblemRowKey(rows[index])),
    );
    const shown =
      entries === rows
        ? rowIndexes
        : entries.flatMap((row, index) =>
            keys.has(getProblemRowKey(row)) ? [index] : [],
          );
    return hasInputProblem && invocationProblemRow === undefined
      ? [INPUT_ROW, ...shown]
      : shown;
  }, [problems, entries, rows, hasInputProblem, invocationProblemRow]);
  const problemStats = useMemo(() => {
    const stats = getProblemStats(
      problems.kindByRow,
      rows,
      childStatuses,
      recoveredRows,
      completedInvocationIds,
    );
    if (isInputRecovered) {
      stats.recovered += 1;
    } else if (inputEntry?.isRetrying && invocationTone !== 'unrecovered') {
      stats.retrying += 1;
    } else if (hasInputProblem) {
      stats.stuckInputStatus = status;
    }
    return stats;
  }, [
    problems,
    rows,
    childStatuses,
    recoveredRows,
    completedInvocationIds,
    hasInputProblem,
    isInputRecovered,
    invocationTone,
    inputEntry,
    status,
  ]);
  const isInputActive =
    hasInputProblem &&
    invocationProblemRow === undefined &&
    activeProblemKey === inputKey;
  const activeProblemIndex = useMemo(
    () =>
      activeProblemKey && activeProblemKey !== inputKey
        ? entries.findIndex((row) => getProblemRowKey(row) === activeProblemKey)
        : -1,
    [activeProblemKey, inputKey, entries],
  );
  const activeProblemPosition = isInputActive
    ? navigableRows.indexOf(INPUT_ROW)
    : activeProblemIndex >= 0
      ? navigableRows.indexOf(activeProblemIndex)
      : -1;
  const selectProblem = useCallback(
    (index: number) => {
      setActiveProblemKey(
        index === INPUT_ROW ? inputKey : getProblemRowKey(entries[index]),
      );
      setAnnouncement(
        `Problem ${formatNumber(navigableRows.indexOf(index) + 1)} of ${formatNumber(navigableRows.length)}`,
      );
    },
    [entries, navigableRows, inputKey],
  );
  const childCheck = useMemo(
    () => ({
      invocationIds: checkIds,
      onProgress: updateCheckProgress,
      progress: checkProgress,
      limit:
        checkIds.length < childIdsToCheck.length
          ? { checked: checkIds.length, total: childIdsToCheck.length }
          : undefined,
    }),
    [checkIds, childIdsToCheck, updateCheckProgress, checkProgress],
  );

  return {
    entries,
    problemTotal: problems.rowIndexes.length + (hasInputProblem ? 1 : 0),
    problemStats,
    inputTone: invocationProblemRow === undefined ? invocationTone : undefined,
    ownFailureEntry,
    isInputActive,
    problemTones,
    pastRetries: enabled && !showErrors ? retriedCommands : undefined,
    isRetryRowExpanded,
    toggleRetryRow,
    isProblemsOnly,
    setProblemsOnly,
    findText,
    setFindText,
    matchCount: filtered?.matches,
    navigableRows,
    activeProblemIndex,
    activeProblemPosition,
    selectProblem,
    announcement,
    childCheck,
  };
}

export const ProblemChildCheck = memo(function ProblemChildCheck({
  invocationIds,
  referenceInvocationId,
  isLive,
  isScrolling,
  onProgress,
}: {
  invocationIds: string[];
  referenceInvocationId: string;
  isLive: boolean;
  isScrolling: boolean;
  onProgress: (
    checked: number,
    total: number,
    failure?: InvocationStatusCheckFailure,
  ) => void;
}) {
  useInvocationStatusCheck(invocationIds, referenceInvocationId, {
    enabled: true,
    batchSize: CHILD_CHECK_BATCH,
    maxPerRefresh: CHILD_CHECK_MAX_PER_REFRESH,
    batchPauseMs: CHILD_CHECK_BATCH_PAUSE_MS,
    shouldShare: isChildProblemStatus,
    refetchInterval: (unfinished) =>
      isLive && !isScrolling && unfinished > 0
        ? getChildCheckInterval(unfinished)
        : false,
    onProgress,
  });
  useEffect(() => () => onProgress(0, 0), [onProgress]);
  return null;
});
