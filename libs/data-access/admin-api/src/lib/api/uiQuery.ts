import type { RestateError } from '@restate/util-errors';
import { toQueryError, type UiQuery } from '@restate/data-access-query';
import type { UseQueryOptions } from '@tanstack/react-query';
import { resolveBaseUrl } from './meta';
import { getQueryContext } from './queryContext';

const UI_QUERY_SCOPE = 'ui-query';

export type UiQueryOptions<Data> = Omit<
  UseQueryOptions<Data, RestateError | Error>,
  'queryFn' | 'queryKey'
>;

export function uiQueryOptions<Args, Data>(
  { key, fn }: UiQuery<Args, Data>,
  baseUrl: string,
  args: Args,
) {
  return {
    queryKey: [UI_QUERY_SCOPE, resolveBaseUrl(baseUrl), key, args],
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      try {
        return await fn(await getQueryContext(baseUrl, signal), args);
      } catch (error) {
        throw toQueryError(error);
      }
    },
    meta: { isAdmin: true },
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  } satisfies UseQueryOptions<Data, RestateError | Error>;
}

export function getUiQueryKey(query: { queryKey: readonly unknown[] }) {
  const [scope, , key] = query.queryKey;
  return scope === UI_QUERY_SCOPE && typeof key === 'string' ? key : undefined;
}
