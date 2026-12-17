import { useEffect, useState } from 'react';
import {
  useGetInvocationStatusDetails,
  useGetPausedError,
  useGetTransientError,
} from '@restate/data-access-admin-api-hooks';
import { useJournalEntriesContext } from '../JournalContext';
import { TARGET_INVOCATION_NOTES } from '../EntryTooltip';
import { getJournalErrorKind, type LastErrorKind } from '../../lastErrorKind';

const TARGET_FAILURE_STALE_TIME = 60_000;
export const TARGET_FAILURE_SETTLE_MS = 500;

export interface TargetInvocationFailure {
  invocationId: string;
  commandIndex?: number;
  kind?: LastErrorKind;
  title?: string;
  message: string;
  restateCode?: string;
  stacktrace?: string;
}

type VisibilityListener = (isVisible: boolean) => void;

const visibilityListeners = new Map<Element, VisibilityListener>();
let visibilityObserver: IntersectionObserver | undefined;

function observeVisibility(element: Element, listener: VisibilityListener) {
  visibilityObserver ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      visibilityListeners.get(entry.target)?.(entry.isIntersecting);
    }
  });
  visibilityListeners.set(element, listener);
  visibilityObserver.observe(element);
  return () => {
    visibilityListeners.delete(element);
    visibilityObserver?.unobserve(element);
  };
}

function useSettledOnScreen(element: Element | null) {
  const [isSettled, setIsSettled] = useState(false);
  useEffect(() => {
    if (!element || isSettled) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopObserving = observeVisibility(element, (isVisible) => {
      clearTimeout(timer);
      if (isVisible) {
        timer = setTimeout(() => setIsSettled(true), TARGET_FAILURE_SETTLE_MS);
      }
    });
    return () => {
      clearTimeout(timer);
      stopObserving();
    };
  }, [element, isSettled]);
  return isSettled;
}

export function useTargetInvocationFailure(
  targetInvocationId: string | undefined,
  callerInvocationId: string | undefined,
) {
  const { referenceInvocationId } = useJournalEntriesContext();
  const { data: target } = useGetInvocationStatusDetails(
    targetInvocationId,
    referenceInvocationId ?? callerInvocationId,
  );
  const isBackingOff = target?.status === 'backing-off';
  const isPaused = target?.status === 'paused';
  const [element, setElement] = useState<HTMLElement | null>(null);
  const isSettled = useSettledOnScreen(
    isBackingOff || isPaused ? element : null,
  );
  const { data: transientError } = useGetTransientError(
    String(targetInvocationId),
    {
      enabled: isBackingOff && isSettled,
      staleTime: TARGET_FAILURE_STALE_TIME,
      refetchOnWindowFocus: false,
    },
  );
  const { data: pausedError } = useGetPausedError(String(targetInvocationId), {
    enabled: isPaused && isSettled,
    staleTime: TARGET_FAILURE_STALE_TIME,
    refetchOnWindowFocus: false,
  });
  const failure = isBackingOff
    ? transientError
    : isPaused
      ? pausedError
      : undefined;

  return {
    ref: setElement,
    failure:
      targetInvocationId && target?.status && failure?.message
        ? ({
            invocationId: targetInvocationId,
            commandIndex: failure.relatedCommandIndex,
            kind: getJournalErrorKind(failure),
            title: TARGET_INVOCATION_NOTES[target.status],
            message: failure.message,
            restateCode: failure.relatedRestateErrorCode,
            stacktrace: failure.stack,
          } satisfies TargetInvocationFailure)
        : undefined,
  };
}
