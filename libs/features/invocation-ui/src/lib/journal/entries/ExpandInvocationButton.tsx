import { useState } from 'react';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Spinner } from '@restate/ui-loading';
import {
  useIsCircularRef,
  useJournalEntriesContext,
  useJournalExpansionContext,
} from '../JournalContext';
import { CallInvokedLoadingError } from './CallInvokedLoadingError';
import { CircularRefWarning } from './CircularRefWarning';

export function ExpandInvocationButton({
  invocationId,
  parentInvocationId,
}: {
  invocationId?: string;
  parentInvocationId?: string;
}) {
  const { addInvocationId, removeInvocationId, disableExpand } =
    useJournalEntriesContext();
  const {
    isPending,
    invocationIds,
    error: invocationsError,
  } = useJournalExpansionContext();
  const isCircularRef = useIsCircularRef(invocationId, parentInvocationId);
  const [isExpandRequested, setIsExpandRequested] = useState(false);

  if (disableExpand || !invocationId) {
    return null;
  }

  const isExpanded = !isCircularRef && invocationIds.includes(invocationId);
  const invokedIsPending = isPending?.[invocationId];
  const invokedError = invocationsError?.[invocationId];

  if (isExpandRequested && isExpanded && !invokedIsPending && !invokedError) {
    setIsExpandRequested(false);
  }

  return (
    <div className="absolute top-0 right-1 bottom-0 flex items-center">
      {isCircularRef ? (
        <CircularRefWarning />
      ) : invokedError ? (
        <CallInvokedLoadingError
          error={invokedError}
          defaultOpen={isExpandRequested}
        />
      ) : (
        <Button
          onClick={() => {
            setIsExpandRequested(!isExpanded);
            if (isExpanded) {
              removeInvocationId?.(invocationId);
            } else {
              addInvocationId?.(invocationId);
            }
          }}
          variant="icon"
          className="z-10 bg-tint-subtle"
          aria-label={isExpanded ? 'Collapse invocation' : 'Expand invocation'}
          aria-expanded={isExpanded}
        >
          {invokedIsPending ? (
            <Spinner />
          ) : (
            <Icon name={isExpanded ? IconName.X : IconName.Plus} size="sm" />
          )}
        </Button>
      )}
    </div>
  );
}
