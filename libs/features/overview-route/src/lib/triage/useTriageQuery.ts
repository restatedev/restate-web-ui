import {
  adminApi,
  useAdminBaseUrl,
  useAPIStatus,
} from '@restate/data-access-admin-api';
import type { components } from '@restate/data-access-admin-api-spec';
import { useQuery } from '@tanstack/react-query';

export function useTriageQuery(
  body: components['schemas']['TriageRequest'],
  automatic = true,
) {
  const baseUrl = useAdminBaseUrl();
  const enabled = useAPIStatus();
  const options = adminApi('query', '/query/v2/invocations/triage', 'post', {
    baseUrl,
    body,
  });
  const interval =
    body.check === 'watch'
      ? 10000
      : body.check === 'services' || body.check === 'deployments'
        ? 30000
        : false;
  return useQuery({
    ...options,
    queryFn: async (...args: Parameters<typeof options.queryFn>) => {
      const started = performance.now();
      const data = await options.queryFn(...args);
      if (!data) throw new Error('Overview check returned no data.');
      return { ...data, slow: performance.now() - started >= 3000 };
    },
    enabled: enabled && automatic,
    retry: false,
    staleTime: body.check === 'services' ? 60000 : 0,
    refetchOnMount: 'always',
    gcTime: interval ? 60000 : 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: (query) =>
      query.state.status === 'error' || query.state.data?.slow
        ? false
        : interval,
  });
}
