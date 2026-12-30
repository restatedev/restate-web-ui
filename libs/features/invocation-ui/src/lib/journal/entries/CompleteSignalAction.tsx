import {
  InvocationMovedOnError,
  useSendInvocationSignal,
} from '@restate/data-access-admin-api-hooks';
import { useCodecRuntime } from '@restate/features-codec';
import { useDialog } from '@restate/ui-dialog';
import { useState } from 'react';
import {
  CompleteActionDialog,
  CompleteForm,
  showCompletedNotification,
} from './CompleteAction';

interface CompleteSignalProps {
  signalName: string;
  invocationId: string;
  journalSize?: number;
  hasArrived?: boolean;
}

export function CompleteSignalAction(props: CompleteSignalProps) {
  return (
    <CompleteActionDialog surface="complete-signal">
      <CompleteSignalForm {...props} />
    </CompleteActionDialog>
  );
}

function CompleteSignalForm({
  signalName,
  invocationId,
  journalSize,
  hasArrived,
}: CompleteSignalProps) {
  const { close } = useDialog();
  const { encode } = useCodecRuntime();
  const [sizeWhenOpened] = useState(journalSize);
  const [movedOnWarning, setMovedOnWarning] = useState<string>();
  const warning =
    movedOnWarning ??
    (hasArrived
      ? 'This signal has already arrived, so another one may complete a later wait for the same name.'
      : undefined);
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
      warning={warning}
      onReset={mutation.reset}
      onComplete={(values) =>
        mutation.mutate({
          signalName,
          journalSize: warning ? undefined : sizeWhenOpened,
          ...values,
        })
      }
    />
  );
}
