import type {
  QueryCacheNotifyEvent,
  Query,
  QueryClient,
} from '@tanstack/react-query';

const QUERY_HEALTH_META_TAG = 'query-health-check';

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
  '/query/virtual-objects/',
  '/query/workflows/',
  '/query/vqueues/',
  '/query/limits/vqueues',
];

function queryPaths(query: Query | QueryCacheNotifyEvent['query']) {
  const queryPath = Array.isArray(query.queryKey)
    ? query.queryKey[0]
    : undefined;
  return [query.meta?.['path'], queryPath].filter(
    (path): path is string => typeof path === 'string',
  );
}

const SKIPPED_INVOCATION_QUERY_PATHS = [
  '/query/invocations/statuses',
  '/query/invocations/ancestors',
];

const ACCEPTED_ACTION_REFRESH_DELAYS = [1_000, 3_000];

const pendingRefreshes = new WeakMap<
  QueryClient,
  ReturnType<typeof setTimeout>[]
>();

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

const STATE_STATS_PATHS = new Set([
  '/query/virtual-objects/{service}/instances/{key}/stats',
  '/query/workflows/{service}/runs/{workflowId}/stats',
]);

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
  service: string,
): boolean {
  const path = query.meta?.['path'];
  return (
    typeof path === 'string' &&
    path.startsWith('/query/services/{name}/') &&
    path.includes('/state') &&
    pathParameters(query)['name'] === service
  );
}

export function isStateQuery(
  query: Query | QueryCacheNotifyEvent['query'],
  service: string,
  key: string,
): boolean {
  if (isServiceStateQuery(query, service)) {
    return true;
  }
  const path = query.meta?.['path'];
  if (typeof path !== 'string' || !STATE_STATS_PATHS.has(path)) {
    return false;
  }
  const params = pathParameters(query);
  return (
    params['service'] === service &&
    (params['key'] ?? params['workflowId']) === key
  );
}

export function invalidateInvocationQueries(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    refetchType: 'active',
    predicate: isInvocationQuery,
  });
}

export function refreshAfterInvocationAction(
  queryClient: QueryClient,
  { isAccepted = false }: { isAccepted?: boolean } = {},
) {
  const pending = pendingRefreshes.get(queryClient) ?? [];
  pending.forEach(clearTimeout);
  pendingRefreshes.delete(queryClient);
  if (isAccepted || pending.length > 0) {
    pendingRefreshes.set(
      queryClient,
      ACCEPTED_ACTION_REFRESH_DELAYS.map((delay, index) =>
        setTimeout(() => {
          if (index === ACCEPTED_ACTION_REFRESH_DELAYS.length - 1) {
            pendingRefreshes.delete(queryClient);
          }
          void queryClient.invalidateQueries(
            { refetchType: 'active', predicate: isInvocationQuery },
            { cancelRefetch: false },
          );
        }, delay),
      ),
    );
  }
  return invalidateInvocationQueries(queryClient);
}

export function isQueryHealthCheckQuery(event: QueryCacheNotifyEvent): boolean {
  return event.query.meta?.[QUERY_HEALTH_META_TAG] === true;
}
