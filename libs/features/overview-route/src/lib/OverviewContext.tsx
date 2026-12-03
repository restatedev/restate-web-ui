import { useTableSort } from '@restate/ui-table';
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useMemo,
  useTransition,
  useState,
} from 'react';
import type { SortDescriptor } from 'react-aria-components';
import { useNavigationType, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { usesStatsTables } from '@restate/data-access-query';
import {
  useFeatures,
  isOverviewRefreshQuery,
} from '@restate/data-access-admin-api';
import { useRestateContext } from '@restate/features-restate-context';
import {
  HANDLER_QUERY_PARAM,
  SERVICE_PLAYGROUND_QUERY_PARAM,
} from '@restate/features-service';
import { toFilterParams } from '@restate/util-invocation-links';
import {
  PANEL_QUERY_PARAM,
  PLAYGROUND_HANDLER_QUERY_PARAM,
} from '@restate/util-panel';
import { useOverviewData } from './useOverviewData';
import { useCompletedTimeline } from './useCompletedTimeline';
import {
  getOverviewMode,
  OVERVIEW_MODE_PARAM,
  type OverviewMode,
} from './overviewMode';

const PRESERVE_PARAMS = [
  SERVICE_PLAYGROUND_QUERY_PARAM,
  PLAYGROUND_HANDLER_QUERY_PARAM,
  HANDLER_QUERY_PARAM,
  PANEL_QUERY_PARAM,
] as const;

type OverviewContextValue = ReturnType<typeof useOverviewData> & {
  completedTimeline: ReturnType<typeof useCompletedTimeline>;
  baseUrl: string;
  filter: string;
  setFilter: (value: string) => void;
  linkParams: URLSearchParams;
  resolvedServiceSortDescriptor: SortDescriptor;
  resolvedDeploymentSortDescriptor: SortDescriptor;
  setServiceSortDescriptor: (value: SortDescriptor | null) => void;
  setDeploymentSortDescriptor: (value: SortDescriptor | null) => void;
  mode: OverviewMode;
  triggerManualRefresh: () => void;
};

const OverviewContext = createContext<OverviewContextValue>(null as never);
const DEFAULT_SORT = {
  column: 'created_at',
  direction: 'descending',
} as const;
const SERVICE_SORT = {
  param: 'serviceSort',
  columns: ['name', 'health', 'invocations', 'created_at'],
};
const DEPLOYMENT_SORT = {
  param: 'deploymentSort',
  columns: ['deployment', 'status', 'invocations', 'created_at'],
};

const DEPLOYMENT_SORT_WITHOUT_STATS = {
  ...DEPLOYMENT_SORT,
  columns: DEPLOYMENT_SORT.columns.filter((id) => id !== 'invocations'),
};

export function OverviewProvider({ children }: { children: ReactNode }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = getOverviewMode(searchParams.get(OVERVIEW_MODE_PARAM));
  const overviewData = useOverviewData({
    deploymentStatusEnabled: mode === 'deployments',
  });
  const completedTimeline = useCompletedTimeline({
    enabled: overviewData.readsEntryIndexes,
  });
  const { baseUrl } = useRestateContext();
  const queryClient = useQueryClient();
  const [isManualRefreshing, startTransition] = useTransition();
  const triggerManualRefresh = useCallback(() => {
    startTransition(async () => {
      await queryClient.refetchQueries(
        {
          type: 'active',
          predicate: isOverviewRefreshQuery,
        },
        { cancelRefetch: true },
      );
    });
  }, [queryClient]);
  const isSummaryLoading = overviewData.isSummaryLoading || isManualRefreshing;

  const [serviceSortDescriptor, setServiceSortDescriptor] =
    useTableSort(SERVICE_SORT);
  const hasStats = usesStatsTables({ features: useFeatures() });
  const [deploymentSortDescriptor, setDeploymentSortDescriptor] = useTableSort(
    hasStats ? DEPLOYMENT_SORT : DEPLOYMENT_SORT_WITHOUT_STATS,
  );
  const currentSearch = searchParams.get('search') ?? '';
  const navigationType = useNavigationType();
  const [filter, setDraft] = useState(currentSearch);
  const [previousSearch, setPreviousSearch] = useState(currentSearch);
  if (currentSearch !== previousSearch) {
    setPreviousSearch(currentSearch);
    if (navigationType !== 'REPLACE') setDraft(currentSearch);
  }
  const setFilter = useCallback(
    (value: string) => {
      setDraft(value);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set('search', value);
          else next.delete('search');
          return next;
        },
        { replace: true, preventScrollReset: true, flushSync: true },
      );
    },
    [setSearchParams],
  );

  const appliedFilters = overviewData.appliedFilters;
  const linkParams = useMemo(() => {
    const next = new URLSearchParams();
    for (const key of PRESERVE_PARAMS) {
      const value = searchParams.get(key);
      if (value != null) next.set(key, value);
    }
    for (const [key, value] of toFilterParams(appliedFilters)) {
      next.set(key, value);
    }
    return next;
  }, [appliedFilters, searchParams]);

  const resolvedServiceSortDescriptor = serviceSortDescriptor ?? DEFAULT_SORT;
  const resolvedDeploymentSortDescriptor =
    deploymentSortDescriptor ?? DEFAULT_SORT;

  const value = useMemo(
    () => ({
      ...overviewData,
      completedTimeline,
      isSummaryLoading,
      baseUrl,
      filter,
      setFilter,
      linkParams,
      resolvedServiceSortDescriptor,
      resolvedDeploymentSortDescriptor,
      setServiceSortDescriptor,
      setDeploymentSortDescriptor,
      mode,
      triggerManualRefresh,
    }),
    [
      overviewData,
      completedTimeline,
      isSummaryLoading,
      baseUrl,
      filter,
      setFilter,
      setServiceSortDescriptor,
      setDeploymentSortDescriptor,
      linkParams,
      resolvedServiceSortDescriptor,
      resolvedDeploymentSortDescriptor,
      mode,
      triggerManualRefresh,
    ],
  );

  return (
    <OverviewContext.Provider value={value}>
      {children}
    </OverviewContext.Provider>
  );
}

export function useOverviewContext() {
  return use(OverviewContext);
}
