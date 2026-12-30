import { useSyncExternalStore } from 'react';
import { focusManager } from '@tanstack/react-query';
import {
  isCompletedInvocationStatus,
  isInvocationNotFound,
  useGetInvocation,
} from '@restate/data-access-admin-api-hooks';
import type { Invocation } from '@restate/data-access-admin-api-spec';

const MIN_POLL_MS = 15_000;
const MIN_POLL_AFTER_ERROR_MS = 60_000;
const MAX_POLL_MS = 5 * 60_000;

export type TabInvocation = Pick<Invocation, 'id' | 'status' | 'isRetrying'>;

export function useInvocationWhileHidden(
  invocation: TabInvocation,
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
      return Math.min(
        Math.max(
          (Date.now() - pageUpdatedAt) / 10,
          state.error ? MIN_POLL_AFTER_ERROR_MS : MIN_POLL_MS,
        ),
        MAX_POLL_MS,
      );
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
