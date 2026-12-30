import {
  InvocationMovedOnError,
  useSendInvocationSignal,
} from '@restate/data-access-admin-api-hooks';
import { useCodecRuntime } from '@restate/features-codec';
import { useDialog } from '@restate/ui-dialog';
import { useState } from 'react';
import {
  CompleteActionButton,
  type CompleteActionTarget,
  CompleteForm,
  showCompletedNotification,
} from './CompleteAction';

interface CompleteSignalProps {
  signalName: string;
  invocationId: string;
  journalSize?: number;
}

export function CompleteSignalAction({
  entry,
  invocation,
  ...props
}: CompleteSignalProps & CompleteActionTarget) {
  return (
    <CompleteActionButton
      surface="complete-signal"
      entry={entry}
      invocation={invocation}
    >
      <CompleteSignalForm {...props} />
    </CompleteActionButton>
  );
}

function CompleteSignalForm({
  signalName,
  invocationId,
  journalSize,
}: CompleteSignalProps) {
  const { close } = useDialog();
  const { encode } = useCodecRuntime();
  const [movedOnWarning, setMovedOnWarning] = useState<string>();
  const [sizeWhenOpened] = useState(journalSize);
  const mutation = useSendInvocationSignal(invocationId, {
    encode,
    onSuccess(_data, variables) {
      close?.();
      showCompletedNotification(variables.signalName, variables.action);
    },
    onError(error) {
      if (error instanceof InvocationMovedOnError) {
        setMovedOnWarning(error.message);
      }
    },
  });

  return (
    <CompleteForm
      noun="signal"
      target={signalName}
      formAction={`/invocations/${invocationId}/signals`}
      withCode
      isPending={mutation.isPending}
      error={
        mutation.error instanceof InvocationMovedOnError ? null : mutation.error
      }
      warning={movedOnWarning}
      onReset={mutation.reset}
      onComplete={(values) =>
        mutation.mutate({
          signalName,
          journalSize: movedOnWarning ? undefined : sizeWhenOpened,
          ...values,
        })
      }
    />
  );
}
