import { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import { EntryProps } from './types';
import { StepLabel } from './StepLabel';

type CommitEntry = Extract<
  JournalEntryV2,
  { type?: 'Commit'; category?: 'event' }
>;

const styles = tv({
  base: 'mr-2 flex min-w-0 items-center gap-1.5',
});

export function Commit(_props: EntryProps<CommitEntry>) {
  return (
    <div className={styles()}>
      <Icon name={IconName.Database} size="xs" tone="subtle" />
      <StepLabel>commit</StepLabel>
    </div>
  );
}
