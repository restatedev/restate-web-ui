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
  attemptKey,
}: {
  invocationId?: string;
  parentInvocationId?: string;
  attemptKey?: string;
}) {
  const { addInvocationId, removeInvocationId, disableExpand } =
    useJournalEntriesContext();
  const {
    isPending,
    invocationIds,
    error: invocationsError,
    nestingHosts,
  } = useJournalExpansionContext();
  const isCircularRef = useIsCircularRef(invocationId, parentInvocationId);

  if (disableExpand || !invocationId) {
    return null;
  }

  const isHere = !attemptKey || nestingHosts?.get(invocationId) === attemptKey;
  const isExpanded =
    !isCircularRef && isHere && invocationIds.includes(invocationId);
  const invokedIsPending = isHere && isPending?.[invocationId];
  const invokedError = invocationsError?.[invocationId];

  return (
    <div className="absolute top-0 right-1 bottom-0 flex items-center">
      {isCircularRef ? (
        <CircularRefWarning />
      ) : invokedError ? (
        <CallInvokedLoadingError error={invokedError} className="" />
      ) : (
        <Button
          onClick={() => {
            if (isExpanded) {
              removeInvocationId?.(invocationId);
            } else {
              addInvocationId?.(invocationId, attemptKey);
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
