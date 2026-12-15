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
import { useListServices, useServiceCatalog } from './hooks';

type ServiceMetadata = components['schemas']['ServiceMetadata'];

export type ActorQueryResponse = components['schemas']['ActorQueryResponse'];
export type ActorQueryValue = components['schemas']['ActorQueryValue'];

export function isActorService(service?: ServiceMetadata) {
  return (
    service?.ty === 'VirtualObject' &&
    service.handlers.some(
      (handler) => handler.protocol_family === 'ExplicitRecovery',
    )
  );
}

export function useActorServices() {
  const catalog = useServiceCatalog();
  const hasVirtualObjects = useMemo(
    () =>
      Array.from(catalog.data.values()).some(
        (service) => service.ty === 'VirtualObject',
      ),
    [catalog.data],
  );
  const { data, isPending, error } = useListServices({
    enabled: hasVirtualObjects,
  });
  const services = useMemo(
    () =>
      Array.from(data.values())
        .filter(isActorService)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data],
  );
  return {
    services,
    isPending: catalog.isPending || (hasVirtualObjects && isPending),
    error: hasVirtualObjects ? error : catalog.error,
  };
}

export function useActorNames() {
  const { services } = useActorServices();
  return useMemo(
    () => new Set(services.map((service) => service.name)),
    [services],
  );
}

function actorQueryPath(service: string, key: string) {
  return `/internal/services/${encodeURIComponent(service)}/query/${encodeURIComponent(key)}`;
}

export function useRefreshActorDatabase(service: string, key: string) {
  const queryClient = useQueryClient();
  const path = actorQueryPath(service, key);
  const isFetching = useIsFetching({ queryKey: [path] }) > 0;
  const refresh = useCallback(
    () => queryClient.refetchQueries({ queryKey: [path], type: 'active' }),
    [path, queryClient],
  );
  return { refresh, isFetching };
}

function actorQueryOptions(
  baseUrl: string,
  service: string,
  key: string,
  sql: string,
) {
  return adminApi('query', '/internal/services/{service}/query/{key}', 'post', {
    baseUrl,
    resolvedPath: actorQueryPath(service, key),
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

export function useQueryActorPages(
  service: string,
  key: string,
  sqls: string[],
) {
  const enabled = useAPIStatus();
  const baseUrl = useAdminBaseUrl();
  return useQueries({
    queries: sqls.map((sql) => ({
      ...ON_REQUEST_ONLY,
      ...actorQueryOptions(baseUrl, service, key, sql),
      enabled: Boolean(service) && Boolean(key) && Boolean(sql) && enabled,
    })),
    combine: keepPages,
  });
}

export function useQueryActor(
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
  const queryOptions = actorQueryOptions(baseUrl, service, key, sql);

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

const CELL_LIMIT = 2_000;
const READS_ROWS = /^\(?\s*(select|with|values)\b/i;

function quoteName(name: string) {
  return `"${name.replaceAll('"', '""')}"`;
}

function trimmedRowsSql(statement: string, columns: string[]) {
  const values = columns.flatMap((column, index) => {
    const name = quoteName(column);
    return [
      `CASE WHEN typeof(${name}) = 'blob' THEN substr(${name}, 1, 0) WHEN typeof(${name}) = 'text' AND length(${name}) > ${CELL_LIMIT} THEN substr(${name}, 1, ${CELL_LIMIT}) ELSE ${name} END AS v${index}`,
      `CASE WHEN typeof(${name}) IN ('text', 'blob') THEN length(${name}) END AS l${index}`,
    ];
  });
  return `SELECT ${values.join(', ')} FROM (\n${statement}\n)`;
}

function blobBytes(base64: string) {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

function cellOf(value: ActorQueryValue | undefined, length: unknown) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') {
    if ('$bigint' in value) return value.$bigint;
    const bytes = typeof length === 'number' ? length : blobBytes(value.$blob);
    return `blob, ${bytes.toLocaleString('en-US')} bytes`;
  }
  if (typeof value === 'string' && typeof length === 'number') {
    return length > CELL_LIMIT ? `${value}…` : value;
  }
  return value;
}

function rowsOf(
  response: ActorQueryResponse,
  columns: string[],
  trimmed: boolean,
) {
  return response.rows.map((row) =>
    Object.fromEntries(
      columns.map((column, index) =>
        trimmed
          ? [column, cellOf(row[index * 2], row[index * 2 + 1])]
          : [column, cellOf(row[index], undefined)],
      ),
    ),
  );
}

export interface ActorSqlData {
  columns: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
  queryDurationMs: number;
}

export function actorSqlHook(service: string, key: string) {
  return function useActorSql(
    sql: string,
    options?: {
      enabled?: boolean;
      gcTime?: number;
      refetchOnMount?: 'always';
      refetchOnWindowFocus?: boolean;
      refetchOnReconnect?: boolean;
      retry?: boolean;
    },
  ) {
    const apiEnabled = useAPIStatus();
    const baseUrl = useAdminBaseUrl();
    const queryKey = [actorQueryPath(service, key), 'sql', sql];
    const result = useQuery<ActorSqlData, Error & { queryDurationMs?: number }>(
      {
        queryKey,
        queryFn: async ({ signal }) => {
          const startedAt = performance.now();
          const read = async (statement: string) => {
            const { queryFn } = actorQueryOptions(
              baseUrl,
              service,
              key,
              statement,
            );
            const data = await queryFn({ signal } as never);
            if (!data) throw new Error('The query returned no result.');
            return data;
          };
          try {
            const statement = sql.trim().replace(/;+\s*$/, '');
            if (!READS_ROWS.test(statement)) {
              const direct = await read(statement);
              return {
                columns: direct.columns,
                rows: rowsOf(direct, direct.columns, false),
                truncated: direct.truncated,
                queryDurationMs: performance.now() - startedAt,
              };
            }
            const { columns } = await read(
              `SELECT * FROM (\n${statement}\n) LIMIT 0`,
            );
            const trimmed = await read(trimmedRowsSql(statement, columns));
            return {
              columns,
              rows: rowsOf(trimmed, columns, true),
              truncated: trimmed.truncated,
              queryDurationMs: performance.now() - startedAt,
            };
          } catch (error) {
            if (error instanceof Error) {
              Object.assign(error, {
                queryDurationMs: performance.now() - startedAt,
              });
            }
            throw error;
          }
        },
        ...options,
        enabled:
          Boolean(service) &&
          Boolean(key) &&
          Boolean(sql) &&
          options?.enabled !== false &&
          apiEnabled,
      },
    );
    return { ...result, queryKey };
  };
}
