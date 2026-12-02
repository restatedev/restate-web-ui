import {
  useGetInvocationStatusDetails,
  useGetPausedError,
  useGetTransientError,
} from '@restate/data-access-admin-api-hooks';
import { useJournalEntriesContext } from '../JournalContext';
import { TARGET_INVOCATION_NOTES } from '../EntryTooltip';

const TARGET_FAILURE_STALE_TIME = 10_000;

export interface TargetInvocationFailure {
  title?: string;
  message: string;
  restateCode?: string;
  stacktrace?: string;
}

export function useTargetInvocationFailure(
  targetInvocationId: string | undefined,
  callerInvocationId: string | undefined,
): TargetInvocationFailure | undefined {
  const { referenceInvocationId } = useJournalEntriesContext();
  const { data: target } = useGetInvocationStatusDetails(
    targetInvocationId,
    referenceInvocationId ?? callerInvocationId,
  );
  const isBackingOff = target?.status === 'backing-off';
  const isPaused = target?.status === 'paused';
  const { data: transientError } = useGetTransientError(
    String(targetInvocationId),
    { enabled: isBackingOff, staleTime: TARGET_FAILURE_STALE_TIME },
  );
  const { data: pausedError } = useGetPausedError(String(targetInvocationId), {
    enabled: isPaused,
    staleTime: TARGET_FAILURE_STALE_TIME,
  });
  const failure = isBackingOff
    ? transientError
    : isPaused
      ? pausedError
      : undefined;

  if (!target?.status || !failure?.message) {
    return undefined;
  }
  return {
    title: TARGET_INVOCATION_NOTES[target.status],
    message: failure.message,
    restateCode: failure.relatedRestateErrorCode,
    stacktrace: failure.stack,
  };
}
