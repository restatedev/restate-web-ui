import {
  partialMatchKey,
  type QueryCacheNotifyEvent,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import { getUiQueryKey } from '@restate/data-access-admin-api';

const QUERY_HEALTH_META_TAG = 'query-health-check';
const SKIP_INVOCATION_ACTION_REFRESH_META_TAG = 'skipInvocationActionRefresh';

export function getSkipInvocationActionRefreshMeta() {
  return { [SKIP_INVOCATION_ACTION_REFRESH_META_TAG]: true } as const;
}

export function isQueryForPath(
  query: Query | QueryCacheNotifyEvent['query'],
  path: string,
  method: string,
): boolean {
  return query.meta?.['path'] === path && query.meta?.['method'] === method;
}

const INVOCATION_QUERY_PATHS = [
  '/query/v2/invocations',
  '/query/invocations/',
  '/query/virtual-objects',
  '/query/workflows',
  '/query/vqueues/',
  '/query/limits/vqueues',
  '/query/deployments/drained',
];

function queryPaths(query: Query | QueryCacheNotifyEvent['query']) {
  const uiQueryKey = getUiQueryKey(query);
  if (uiQueryKey) {
    return [`/query/${uiQueryKey}`];
  }
  return [query.meta?.['path'], query.queryKey[0]].filter(
    (path): path is string => typeof path === 'string',
  );
}

const SKIPPED_INVOCATION_QUERY_PATHS = [
  '/query/invocations/statuses',
  '/query/invocations/ancestors',
];

const ACCEPTED_ACTION_REFRESH_DELAYS = [1_000, 3_000];

const pendingRefreshes = new WeakMap<QueryClient, symbol>();

export function isInvocationQuery(
  query: Query | QueryCacheNotifyEvent['query'],
): boolean {
  return queryPaths(query).some(
    (path) =>
      !path.includes('/journal/') &&
      !SKIPPED_INVOCATION_QUERY_PATHS.some((prefix) =>
        path.startsWith(prefix),
      ) &&
      INVOCATION_QUERY_PATHS.some((prefix) => path.startsWith(prefix)),
  );
}

function isRefreshedAfterInvocationAction(
  query: Query | QueryCacheNotifyEvent['query'],
): boolean {
  return (
    query.meta?.[SKIP_INVOCATION_ACTION_REFRESH_META_TAG] !== true &&
    isInvocationQuery(query)
  );
}

const STATE_STATS_PATHS = new Set([
  '/query/virtual-objects/{service}/instances/{key}/stats',
  '/query/workflows/{service}/runs/{workflowId}/stats',
]);

const OBJECT_LIST_PATHS = new Set([
  '/query/virtual-objects',
  '/query/workflows',
]);

export function isObjectListQuery(
  query: Query | QueryCacheNotifyEvent['query'],
): boolean {
  const path = query.meta?.['path'];
  return typeof path === 'string' && OBJECT_LIST_PATHS.has(path);
}

function pathParameters(
  query: Query | QueryCacheNotifyEvent['query'],
): Record<string, unknown> {
  const [, options] = Array.isArray(query.queryKey) ? query.queryKey : [];
  return (
    (options as { parameters?: { path?: Record<string, unknown> } })?.parameters
      ?.path ?? {}
  );
}

export function isServiceStateQuery(
  query: Query | QueryCacheNotifyEvent['query'],
  service?: string,
): boolean {
  const path = query.meta?.['path'];
  return (
    typeof path === 'string' &&
    path.startsWith('/query/services/{name}/') &&
    path.includes('/state') &&
    (service === undefined || pathParameters(query)['name'] === service)
  );
}

export function isStateQuery(
  query: Query | QueryCacheNotifyEvent['query'],
  service: string,
  key: string,
): boolean {
  if (isServiceStateQuery(query, service) || isObjectListQuery(query)) {
    return true;
  }
  const path = query.meta?.['path'];
  const params = pathParameters(query);
  if (typeof path !== 'string' || !STATE_STATS_PATHS.has(path)) {
    return false;
  }
  return (
    params['service'] === service &&
    (params['key'] ?? params['workflowId']) === key
  );
}

export function invalidateInvocationQueries(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    refetchType: 'active',
    predicate: isRefreshedAfterInvocationAction,
  });
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

async function refreshUntilApplied(
  queryClient: QueryClient,
  run: symbol,
  firstRefresh: Promise<void>,
) {
  const startedAt = Date.now();
  await firstRefresh;
  for (const [index, delay] of ACCEPTED_ACTION_REFRESH_DELAYS.entries()) {
    const nextDelay = ACCEPTED_ACTION_REFRESH_DELAYS[index + 1];
    if (nextDelay !== undefined && Date.now() - startedAt >= nextDelay) {
      continue;
    }
    await wait(startedAt + delay - Date.now());
    if (pendingRefreshes.get(queryClient) !== run) {
      return;
    }
    await queryClient.invalidateQueries(
      { refetchType: 'active', predicate: isRefreshedAfterInvocationAction },
      { cancelRefetch: false },
    );
  }
  if (pendingRefreshes.get(queryClient) === run) {
    pendingRefreshes.delete(queryClient);
  }
}

export function refreshAfterInvocationAction(
  queryClient: QueryClient,
  { isAccepted = false }: { isAccepted?: boolean } = {},
) {
  const refresh = invalidateInvocationQueries(queryClient);
  if (isAccepted || pendingRefreshes.has(queryClient)) {
    const run = Symbol();
    pendingRefreshes.set(queryClient, run);
    void refreshUntilApplied(queryClient, run, refresh);
  }
  return refresh;
}

const DEPLOYMENT_QUERY_PATHS = [
  '/services',
  '/deployments',
  '/query/deployments/',
];

const SERVICE_CATALOG_QUERY_KEY = [
  '/query',
  { parameters: { query: { name: 'service-catalog' } } },
];

export function isDeploymentQuery(query: Query) {
  return (
    partialMatchKey(query.queryKey, SERVICE_CATALOG_QUERY_KEY) ||
    queryPaths(query).some((path) =>
      DEPLOYMENT_QUERY_PATHS.some((prefix) => path.startsWith(prefix)),
    )
  );
}

export function refreshAfterDeploymentChange(
  queryClient: QueryClient,
  loadedBefore = Infinity,
) {
  const predicate = (query: Query) =>
    isDeploymentQuery(query) && query.state.dataUpdatedAt < loadedBefore;
  queryClient.removeQueries({
    predicate: (query) => query.getObserversCount() === 0 && predicate(query),
  });
  return queryClient.invalidateQueries(
    { predicate },
    { cancelRefetch: loadedBefore === Infinity },
  );
}

export function reloadFailedServiceLists(queryClient: QueryClient) {
  return queryClient.refetchQueries(
    {
      type: 'active',
      predicate: ({ queryKey, state }) =>
        state.status === 'error' &&
        (partialMatchKey(queryKey, SERVICE_CATALOG_QUERY_KEY) ||
          queryKey[0] === '/services' ||
          queryKey[0] === '/deployments'),
    },
    { cancelRefetch: false },
  );
}

export function isQueryHealthCheckQuery(event: QueryCacheNotifyEvent): boolean {
  return event.query.meta?.[QUERY_HEALTH_META_TAG] === true;
}
