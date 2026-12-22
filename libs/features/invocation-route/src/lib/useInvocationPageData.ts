import { useState } from 'react';
import {
  getPollInterval,
  useGetInvocationJournalWithInvocationV2,
} from '@restate/data-access-admin-api-hooks';

const FIRST_LOAD_INTERVAL_MS = 1_000;

export function useInvocationPageData(id: string | undefined) {
  const query = useGetInvocationJournalWithInvocationV2(String(id), {
    refetchOnMount: true,
    staleTime: 0,
    enabled: Boolean(id),
    refetchInterval: ({ state }) =>
      state.data ? false : getPollInterval(state, FIRST_LOAD_INTERVAL_MS),
  });
  const { data, error, errorUpdateCount } = query;
  const [last, setLast] = useState({ id, error });
  if (error && (error !== last.error || id !== last.id)) {
    setLast({ id, error });
  }
  const loadError =
    error ?? (errorUpdateCount > 0 && id === last.id ? last.error : null);

  return { ...query, loadError: data ? null : loadError };
}
