import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { withUiFeatures } from '@restate/data-access-query';
import {
  useIsFeatureFlagEnabled,
  useQueryEngine,
  type FeatureFlag,
  type QueryEngine,
} from '@restate/util-feature-flag';
import { useAdminBaseUrl } from '../AdminBaseUrlProvider';
import { adminApi } from './adminApi';
import {
  getEnabledFeatures,
  metaQueryOptions,
  type MetaSnapshot,
} from './meta';
import { HookQueryOptions } from './hookTypes';
import { getEnabledUiFeatures } from './uiFeatures';

const EMPTY_FEATURES: Set<string> = new Set();
const SERVER_INFO_STALE_TIME = 5 * 60_000;

function selectEnabledFeatures(
  meta: MetaSnapshot,
  queryEngine?: QueryEngine,
): Set<string> {
  const enabled = getEnabledFeatures(meta, queryEngine);
  return enabled.length === 0 ? EMPTY_FEATURES : new Set(enabled);
}

export function useVersion(options?: HookQueryOptions<'/version', 'get'>) {
  const baseUrl = useAdminBaseUrl();
  const queryOptions = adminApi('query', '/version', 'get', { baseUrl });

  return useQuery({
    ...queryOptions,
    staleTime: SERVER_INFO_STALE_TIME,
    ...options,
    meta: { ...queryOptions.meta, ...getOverviewRefreshMeta() },
  });
}

/**
 * Enabled features for the current admin baseUrl. Backed by the meta
 * cache (`['meta', baseUrl]`); first read returns the app-registered
 * fallback while `/version` fires in the background.
 */
export function useFeatures(): Set<string> {
  const baseUrl = useAdminBaseUrl();
  const queryEngine = useQueryEngine();
  const select = useCallback(
    (meta: MetaSnapshot) => selectEnabledFeatures(meta, queryEngine),
    [queryEngine],
  );
  const { data } = useQuery({
    ...metaQueryOptions(baseUrl),
    select,
  });
  return data ?? EMPTY_FEATURES;
}

export function useIsMetaLoaded(): boolean {
  const { isPlaceholderData } = useQuery(metaQueryOptions(useAdminBaseUrl()));
  return !isPlaceholderData;
}

export function useQueryHandlerFeatures(): Set<string> {
  const features = useFeatures();
  const isIndexesEnabled = useIsFeatureFlagEnabled('FEATURE_INDEXES_V1');
  const isScopeSwitcherEnabled = useIsFeatureFlagEnabled(
    'FEATURE_SCOPE_SWITCHER',
  );
  return useMemo(() => {
    const flags: Partial<Record<FeatureFlag, boolean>> = {
      FEATURE_INDEXES_V1: isIndexesEnabled,
      FEATURE_SCOPE_SWITCHER: isScopeSwitcherEnabled,
    };
    return withUiFeatures(
      features,
      getEnabledUiFeatures(features, (flag) => Boolean(flags[flag])),
    );
  }, [features, isIndexesEnabled, isScopeSwitcherEnabled]);
}

export function useHealth(options?: HookQueryOptions<'/health', 'get'>) {
  const baseUrl = useAdminBaseUrl();
  const queryOptions = adminApi('query', '/health', 'get', { baseUrl });
  return useQuery({
    ...queryOptions,
    staleTime: SERVER_INFO_STALE_TIME,
    ...options,
    meta: { ...queryOptions.meta, ...getOverviewRefreshMeta() },
  });
}

const QUERY_HEALTH_META_TAG = 'query-health-check';
const OVERVIEW_REFRESH_META_TAG = 'overviewRefresh';

export function getQueryHealthCheckMeta() {
  return { [QUERY_HEALTH_META_TAG]: true };
}

export function getOverviewRefreshMeta() {
  return { [OVERVIEW_REFRESH_META_TAG]: true } as const;
}

export function isOverviewRefreshQuery(query: {
  meta?: Record<string, unknown>;
}) {
  return query.meta?.[OVERVIEW_REFRESH_META_TAG] === true;
}

export function useQueryHealthCheck(options?: {
  enabled?: boolean;
  refetchInterval?: number;
}) {
  const baseUrl = useAdminBaseUrl();
  const queryOptions = adminApi('query', '/query', 'post', {
    baseUrl,
    body: { query: 'SELECT 1 FROM sys_invocation_status LIMIT 1' },
    parameters: { query: { name: 'health-check' } },
  });

  return useQuery({
    ...queryOptions,
    staleTime: SERVER_INFO_STALE_TIME,
    refetchOnWindowFocus: true,
    ...options,
    meta: {
      ...queryOptions.meta,
      ...getQueryHealthCheckMeta(),
      ...getOverviewRefreshMeta(),
    },
    retry: false,
  });
}
