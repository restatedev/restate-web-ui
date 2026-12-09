import type { components } from '@restate/data-access-admin-api-spec';
import {
  adminApi,
  useAdminBaseUrl,
  useAPIStatus,
  type HookQueryOptions,
} from '@restate/data-access-admin-api';
import { useQuery } from '@tanstack/react-query';
import { useListServices } from './hooks';

export type SessionObjectQueryResponse =
  components['schemas']['SessionObjectQueryResponse'];
export type SessionObjectQueryValue =
  components['schemas']['SessionObjectQueryValue'];

export function useIsSessionObject(service?: string) {
  const { data } = useListServices({ enabled: Boolean(service) });
  const metadata = service ? data.get(service) : undefined;
  return (
    metadata?.ty === 'VirtualObject' &&
    metadata.handlers.some(
      (handler) => handler.protocol_family === 'ExplicitRecovery',
    )
  );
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
  const queryOptions = adminApi(
    'query',
    '/internal/services/{service}/query/{key}',
    'post',
    {
      baseUrl,
      parameters: { path: { service, key } },
      body: { sql },
    },
  );

  return useQuery({
    ...queryOptions,
    ...options,
    enabled: options?.enabled !== false && enabled,
  });
}
