import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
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
import { getWaitWarning } from './getWaitWarning';
import type { EntryProps } from './types';

interface CompleteSignalProps {
  signalName: string;
  invocation: NonNullable<EntryProps<JournalEntryV2>['invocation']>;
  journalSize?: number;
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
  invocation,
  journalSize,
}: CompleteSignalProps) {
  const { close } = useDialog();
  const { encode } = useCodecRuntime();
  const [movedOnWarning, setMovedOnWarning] = useState<string>();
  const [warningWhenOpened] = useState(() =>
    getWaitWarning(signalName, invocation),
  );
  const { journal_size: loadedSize = journalSize } = invocation;
  const [sizeWhenOpened] = useState(
    warningWhenOpened || journalSize === undefined || loadedSize === undefined
      ? loadedSize
      : Math.min(journalSize, loadedSize),
  );
  const mutation = useSendInvocationSignal(invocation.id, {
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
      formAction={`/invocations/${invocation.id}/signals`}
      withCode
      isPending={mutation.isPending}
      error={
        mutation.error instanceof InvocationMovedOnError ? null : mutation.error
      }
      warning={movedOnWarning ?? warningWhenOpened}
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
