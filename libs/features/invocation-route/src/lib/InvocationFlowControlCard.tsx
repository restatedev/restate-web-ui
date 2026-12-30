import type {
  JournalEntryV2,
  VqueueSnapshot,
} from '@restate/data-access-admin-api-spec';
import { CompleteFormHost } from '@restate/features-invocation-ui';
import { InvocationJourneyCard } from './InvocationJourneyCard';
import {
  type InvocationJourneySource,
  useInvocationJourneyModel,
} from './useInvocationJourneyModel';

export interface InvocationFlowControlCardProps {
  invocation: InvocationJourneySource;
  data?: VqueueSnapshot;
  journalEntries?: JournalEntryV2[];
  linkService?: boolean;
}

export function InvocationFlowControlCard({
  linkService = true,
  ...props
}: InvocationFlowControlCardProps) {
  const model = useInvocationJourneyModel(props);
  return (
    <CompleteFormHost key={props.invocation.id}>
      {model && (
        <InvocationJourneyCard model={model} linkService={linkService} />
      )}
    </CompleteFormHost>
  );
}
