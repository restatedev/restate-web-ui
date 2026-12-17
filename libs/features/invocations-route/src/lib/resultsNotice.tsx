import { EmptyState } from '@restate/ui-empty-state';
import { Icon, IconName } from '@restate/ui-icons';
import { formatNumber } from '@restate/util-intl';

export function ResultsNotice({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="flex min-h-9 w-full shrink-0 items-center gap-2 rounded-xl border border-default bg-subtle px-2.5 py-2 text-xs text-tertiary"
    >
      <Icon name={IconName.Info} size="sm" tone="subtle" />
      <span>{message}</span>
    </div>
  );
}

export function getResultsNoticeMessage({
  countsDisagree,
  listIsSettled,
  isPartial,
  isSampled = false,
  statusChangedCount,
}: {
  countsDisagree: boolean;
  listIsSettled: boolean;
  isPartial: boolean;
  isSampled?: boolean;
  statusChangedCount: number;
}) {
  const messages = [];
  if (countsDisagree) {
    messages.push(
      'Counts and results differ. Invocations may have changed between requests.',
    );
  }
  if (listIsSettled && isPartial) {
    messages.push(
      isSampled
        ? 'This is a partial scan and may miss invocations. Choose Complete in the Scan menu to see them all.'
        : 'This view may not include every matching invocation.',
    );
  }
  if (listIsSettled && statusChangedCount > 0) {
    messages.push(
      `${formatNumber(statusChangedCount)} ${statusChangedCount === 1 ? 'invocation changed' : 'invocations changed'} status while results were loading. The latest status is shown.`,
    );
  }
  return messages.join(' ');
}

export function CountsDisagreeEmptyState() {
  return (
    <EmptyState
      icon={IconName.TriangleAlert}
      intent="warning"
      title="Counts and results differ"
      description="No invocations were returned, but the counts indicate matching invocations. Invocations may have changed between requests."
    />
  );
}
