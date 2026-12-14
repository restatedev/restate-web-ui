import type { components } from '@restate/data-access-admin-api-spec';
import {
  adminApi,
  useAdminBaseUrl,
  useAPIStatus,
  type HookQueryOptions,
} from '@restate/data-access-admin-api';
import {
  useIsFetching,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useListServices } from './hooks';

type ServiceMetadata = components['schemas']['ServiceMetadata'];

export type SessionObjectQueryResponse =
  components['schemas']['SessionObjectQueryResponse'];
export type SessionObjectQueryValue =
  components['schemas']['SessionObjectQueryValue'];

export function isSessionObjectService(service?: ServiceMetadata) {
  return (
    service?.ty === 'VirtualObject' &&
    service.handlers.some(
      (handler) => handler.protocol_family === 'ExplicitRecovery',
    )
  );
}

export function useSessionObjectServices() {
  const { data, isPending, error } = useListServices();
  const services = useMemo(
    () =>
      Array.from(data.values())
        .filter(isSessionObjectService)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data],
  );
  return { services, isPending, error };
}

function sessionObjectQueryPath(service: string, key: string) {
  return `/internal/services/${encodeURIComponent(service)}/query/${encodeURIComponent(key)}`;
}

export function useRefreshSessionObjectDatabase(service: string, key: string) {
  const queryClient = useQueryClient();
  const path = sessionObjectQueryPath(service, key);
  const isFetching = useIsFetching({ queryKey: [path] }) > 0;
  const refresh = useCallback(
    () => queryClient.refetchQueries({ queryKey: [path], type: 'active' }),
    [path, queryClient],
  );
  return { refresh, isFetching };
}

function sessionObjectQueryOptions(
  baseUrl: string,
  service: string,
  key: string,
  sql: string,
) {
  return adminApi('query', '/internal/services/{service}/query/{key}', 'post', {
    baseUrl,
    resolvedPath: sessionObjectQueryPath(service, key),
    parameters: { path: { service, key } },
    body: { sql },
  });
}

function keepPages<T>(results: T) {
  return results;
}

const ON_REQUEST_ONLY = {
  retry: false,
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

export function useQuerySessionObjectPages(
  service: string,
  key: string,
  sqls: string[],
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  return useQueries({
    queries: sqls.map((sql) => ({
      ...ON_REQUEST_ONLY,
      ...sessionObjectQueryOptions(baseUrl, service, key, sql),
      enabled: Boolean(service) && Boolean(key) && Boolean(sql) && enabled,
    })),
    combine: keepPages,
  });
}

export function useQuerySessionObject(
  service: string,
  key: string,
  sql: string,
  options?: HookQueryOptions<
    '/internal/services/{service}/query/{key}',
    'post'
  >,
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  const queryOptions = sessionObjectQueryOptions(baseUrl, service, key, sql);

  return useQuery({
    ...ON_REQUEST_ONLY,
    ...queryOptions,
    ...options,
    enabled:
      Boolean(service) &&
      Boolean(key) &&
      Boolean(sql) &&
      options?.enabled !== false &&
      enabled,
  });
}
