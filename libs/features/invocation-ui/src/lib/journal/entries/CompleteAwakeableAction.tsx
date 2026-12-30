import { useCompleteAwakeable } from '@restate/data-access-admin-api-hooks';
import { useCodecRuntime } from '@restate/features-codec';
import { useDialog } from '@restate/ui-dialog';
import {
  CompleteActionButton,
  type CompleteActionTarget,
  CompleteForm,
  showCompletedNotification,
} from './CompleteAction';

interface CompleteAwakeableProps {
  awakeableId: string;
  invocationId: string;
}

export function CompleteAwakeableAction({
  entry,
  invocation,
  ...props
}: CompleteAwakeableProps & CompleteActionTarget) {
  return (
    <CompleteActionButton
      surface="complete-awakeable"
      entry={entry}
      invocation={invocation}
    >
      <CompleteAwakeableForm {...props} />
    </CompleteActionButton>
  );
}

function CompleteAwakeableForm({
  awakeableId,
  invocationId,
}: CompleteAwakeableProps) {
  const { close } = useDialog();
  const { encode } = useCodecRuntime();
  const mutation = useCompleteAwakeable(invocationId, {
    encode,
    onSuccess(_data, variables) {
      close?.();
      showCompletedNotification(variables.awakeableId, variables.action);
    },
  });

  return (
    <CompleteForm
      noun="awakeable"
      target={awakeableId}
      formAction={`/invocations/${invocationId}/awakeables`}
      isPending={mutation.isPending}
      error={mutation.error}
      onReset={mutation.reset}
      onComplete={(values) => mutation.mutate({ awakeableId, ...values })}
    />
  );
}
