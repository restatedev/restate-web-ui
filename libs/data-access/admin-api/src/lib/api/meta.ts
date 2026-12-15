import { getQueryClient } from '@restate/util-react-query';
import type {
  Query,
  QueryClient,
  UseQueryOptions,
} from '@tanstack/react-query';
import {
  hasInvocationDeploymentTagColumn,
  hasInvocationStageColumns,
  hasServiceDeploymentTable,
  hasVqueueTargetColumns,
  INVOCATION_DEPLOYMENT_TAG_COLUMN_FEATURE,
  INVOCATION_STAGE_COLUMNS_FEATURE,
  QUERY_ENGINE_V2_DEFAULT_FEATURE,
  SERVER_COLUMNS_QUERY,
  SERVICE_DEPLOYMENT_TABLE_FEATURE,
  STATS_SERVER_FEATURE,
  STATS_TABLES_QUERY_ENGINE_FEATURE,
  VQUEUE_TARGET_COLUMNS_FEATURE,
} from '@restate/data-access-query';
import { isQueryEngine, type QueryEngine } from '@restate/util-feature-flag';
import { adminApi } from './adminApi';

/**
 * Snapshot of the server's meta — `/version` plus anything else we
 * might fold in later. Kept under its own queryKey so future fields
 * have a stable home.
 */
export interface MetaSnapshot {
  version?: string;
  max_admin_api_version?: number;
  /** Raw flags; the middleware filters to enabled names when building the header. */
  features?: Record<string, boolean>;
  query_engine?: { default_engine?: string; stats_tables?: boolean };
  invocation_stage_columns?: boolean;
  vqueue_target_columns?: boolean;
  service_deployment_table?: boolean;
  invocation_deployment_tag_column?: boolean;
}

function resolveBaseUrl(baseUrl: string): string {
  return baseUrl === '' && typeof window !== 'undefined'
    ? window.location.origin
    : baseUrl;
}

export const metaQueryKey = (baseUrl: string) =>
  ['meta', resolveBaseUrl(baseUrl)] as const;

export function getServerQueryEngine(
  meta?: MetaSnapshot,
): QueryEngine | undefined {
  const engine = meta?.query_engine?.default_engine;
  return isQueryEngine(engine) ? engine : undefined;
}

export function getDeploymentCapabilities(
  meta?: Pick<MetaSnapshot, 'max_admin_api_version' | 'features'>,
) {
  const supportsSafeDeploymentDelete = (meta?.max_admin_api_version ?? 0) >= 6;
  return {
    supportsSafeDeploymentDelete,
    supportsDeploymentTags:
      supportsSafeDeploymentDelete &&
      meta?.features?.['deployment_tags'] === true,
  };
}

function getServerFeatures(meta?: MetaSnapshot): string[] {
  const statsTables = meta?.query_engine?.stats_tables;
  const enabled = Object.entries(meta?.features ?? {})
    .filter(([, on]) => on)
    .map(([name]) => name);
  if (typeof statsTables !== 'boolean') {
    return enabled;
  }
  const others = enabled.filter((name) => name !== STATS_SERVER_FEATURE);
  return statsTables ? [...others, STATS_TABLES_QUERY_ENGINE_FEATURE] : others;
}

export function getEnabledFeatures(
  meta?: MetaSnapshot,
  queryEngine?: QueryEngine,
): string[] {
  const features = [
    ...getServerFeatures(meta),
    ...(meta?.invocation_stage_columns
      ? [INVOCATION_STAGE_COLUMNS_FEATURE]
      : []),
    ...(meta?.vqueue_target_columns ? [VQUEUE_TARGET_COLUMNS_FEATURE] : []),
    ...(meta?.service_deployment_table
      ? [SERVICE_DEPLOYMENT_TABLE_FEATURE]
      : []),
    ...(meta?.invocation_deployment_tag_column
      ? [INVOCATION_DEPLOYMENT_TAG_COLUMN_FEATURE]
      : []),
  ];
  if (!queryEngine || !getServerQueryEngine(meta)) {
    return features;
  }
  const others = features.filter(
    (name) => name !== QUERY_ENGINE_V2_DEFAULT_FEATURE,
  );
  return queryEngine === 'v2'
    ? [...others, QUERY_ENGINE_V2_DEFAULT_FEATURE]
    : others;
}

const lastEnabledFeatures = new WeakMap<QueryClient, Map<string, string>>();

/**
 * The meta snapshot is persisted across sessions so `/query/*` requests
 * can use last session's server features immediately instead of waiting
 * for `/version` (no startup waterfall). Features rarely change, but when
 * they do (server upgrade/downgrade, a feature toggled off), queries sent
 * with the restored flags may target tables the server no longer has.
 *
 * Called for every successful query: when a `meta` snapshot's enabled
 * features differ from the previous one for the same base URL (typically
 * the restored snapshot followed by the fresh `/version`), reset the
 * `/query/*` queries that already failed or are still in flight with the
 * old flags, so they rerun with the new ones. Queries that succeeded are
 * left alone.
 */
export function retryQueryHandlersOnFeatureChange<TError>(
  queryClient: QueryClient,
  data: unknown,
  query: Query<unknown, TError, unknown, readonly unknown[]>,
) {
  const [scope, baseUrl] = query.queryKey;
  if (scope !== 'meta' || typeof baseUrl !== 'string') {
    return;
  }
  const seen = lastEnabledFeatures.get(queryClient) ?? new Map();
  lastEnabledFeatures.set(queryClient, seen);
  const features = getEnabledFeatures(data as MetaSnapshot)
    .sort()
    .join(',');
  const previous = seen.get(baseUrl);
  seen.set(baseUrl, features);
  if (previous === undefined || previous === features) {
    return;
  }

  // `reset()` cancels in-flight fetches. Each query is reset by its own key
  // because `resetQueries` re-applies its filter for the refetch step after
  // resetting, when no query is `error`/`fetching` any more, so a status
  // predicate there would refetch nothing.
  queryClient
    .getQueryCache()
    .findAll({
      predicate: ({ queryKey: [path], state }) =>
        typeof path === 'string' &&
        path.startsWith('/query/') &&
        (state.status === 'error' || state.fetchStatus === 'fetching'),
    })
    .forEach(({ queryKey }) => {
      void queryClient.resetQueries({ queryKey, exact: true });
    });
}

/** App-registered fallback. Surfaced as `placeholderData` and as a graceful-failure value. */
let metaFallback: MetaSnapshot = {};
export function setMetaFallback(meta: MetaSnapshot): void {
  metaFallback = meta;
}

/**
 * App-registered per-query persister
 * (`experimental_createQueryPersister(...).persisterFn`). Backs the
 * meta cache with cross-session storage (localStorage / cookie / …).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type MetaPersisterFn = (...args: any[]) => any;

let metaPersister: MetaPersisterFn | undefined;
export function setMetaPersister(p: MetaPersisterFn): void {
  metaPersister = p;
}

async function fetchServerColumns(
  baseUrl: string,
): Promise<
  Pick<
    MetaSnapshot,
    | 'invocation_stage_columns'
    | 'vqueue_target_columns'
    | 'service_deployment_table'
    | 'invocation_deployment_tag_column'
  >
> {
  try {
    const data = await getQueryClient().ensureQueryData(
      adminApi('query', '/query', 'post', {
        baseUrl,
        body: { query: SERVER_COLUMNS_QUERY },
        parameters: { query: { name: 'server-columns' } },
      }),
    );
    return {
      invocation_stage_columns: hasInvocationStageColumns(data?.rows),
      vqueue_target_columns: hasVqueueTargetColumns(data?.rows),
      service_deployment_table: hasServiceDeploymentTable(data?.rows),
      invocation_deployment_tag_column: hasInvocationDeploymentTagColumn(
        data?.rows,
      ),
    };
  } catch {
    return {};
  }
}

async function fetchMeta(baseUrl: string): Promise<MetaSnapshot> {
  const serverColumns = fetchServerColumns(baseUrl);
  try {
    const data = await getQueryClient().ensureQueryData(
      adminApi('query', '/version', 'get', { baseUrl }),
    );
    return {
      version: data?.version,
      max_admin_api_version: data?.max_admin_api_version,
      features: data?.features,
      query_engine: data?.query_engine ?? undefined,
      ...(await serverColumns),
    };
  } catch {
    // Network/auth failure — degrade to fallback so callers always
    // get a valid snapshot.
    return metaFallback;
  }
}

/**
 * `placeholderData` (not `initialData`) is the key choice here: it's
 * returned by `useQuery` while pending but is NOT written to the cache,
 * so `ensureQueryData` and the persister still see an empty slot and
 * run the queryFn/restore-from-storage path. `staleTime: Infinity`
 * keeps the resolved snapshot pinned for the rest of the session.
 */
export function metaQueryOptions(
  baseUrl: string,
): UseQueryOptions<
  MetaSnapshot,
  Error,
  MetaSnapshot,
  ReturnType<typeof metaQueryKey>
> {
  return {
    queryKey: metaQueryKey(baseUrl),
    queryFn: () => fetchMeta(resolveBaseUrl(baseUrl)),
    placeholderData: metaFallback,
    staleTime: Infinity,
    ...(metaPersister
      ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
        { persister: metaPersister as any }
      : {}),
  };
}
