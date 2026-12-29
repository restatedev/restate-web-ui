import { useSyncExternalStore } from 'react';
import { focusManager } from '@tanstack/react-query';
import {
  isCompletedInvocationStatus,
  isInvocationNotFound,
  useGetInvocation,
} from '@restate/data-access-admin-api-hooks';
import type { Invocation } from '@restate/data-access-admin-api-spec';

const POLL_MS = 15_000;
const SLOW_POLL_MS = 60_000;
const SLOW_DOWN_AFTER_MS = 10 * 60_000;

export function useInvocationWhileHidden(
  invocation: Pick<Invocation, 'id' | 'status' | 'target'>,
  pageUpdatedAt: number,
) {
  const isVisible = useSyncExternalStore(focusManager.subscribe, () =>
    focusManager.isFocused(),
  );
  const isEnded = isCompletedInvocationStatus(invocation.status);
  const { data, dataUpdatedAt, error } = useGetInvocation(invocation.id, {
    enabled: !isVisible && !isEnded,
    retry: false,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: true,
    refetchInterval: ({ state }) => {
      if (
        isCompletedInvocationStatus(state.data?.status) ||
        isInvocationNotFound(state.error)
      ) {
        return false;
      }
      return state.error || Date.now() - pageUpdatedAt > SLOW_DOWN_AFTER_MS
        ? SLOW_POLL_MS
        : POLL_MS;
    },
  });

  if (isEnded) {
    return invocation;
  }
  if (isInvocationNotFound(error)) {
    return undefined;
  }
  return data && dataUpdatedAt > pageUpdatedAt ? data : invocation;
}
