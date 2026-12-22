import type {
  Invocation,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { JournalRetentionExplainer } from '@restate/features-explainers';
import { ContentPanelSection } from '@restate/ui-content-panel';
import { EmptyState } from '@restate/ui-empty-state';
import { IconName } from '@restate/ui-icons';
import { DateTooltip } from '@restate/ui-tooltip';
import {
  addDurationToDate,
  formatDurations,
  normaliseDuration,
  parseISODuration,
} from '@restate/util-intl';
import { useDurationSinceLastSnapshot } from '@restate/util-snapshot-time';

export function hasRemovedJournal(
  invocation?: Invocation & { journal?: { entries?: JournalEntryV2[] } },
) {
  const entries = invocation?.journal?.entries;
  return Boolean(
    invocation?.completed_at &&
    entries?.every((entry) => entry.category === 'event'),
  );
}

function RemovalReason({ invocation }: { invocation: Invocation }) {
  const durationSinceLastSnapshot = useDurationSinceLastSnapshot();
  const { completed_at, journal_retention } = invocation;
  if (!completed_at || !journal_retention) {
    return null;
  }

  const retention = normaliseDuration(parseISODuration(journal_retention));
  const retainedUntil = addDurationToDate(completed_at, retention);
  if (retainedUntil.getTime() === new Date(completed_at).getTime()) {
    return (
      <>
        <JournalRetentionExplainer>Journal retention</JournalRetentionExplainer>{' '}
        is 0, so the entries were deleted as soon as the invocation completed.
      </>
    );
  }

  const { isPast, ...sinceRetentionEnd } =
    durationSinceLastSnapshot(retainedUntil);
  if (!isPast) {
    return (
      <>
        It was purged before its{' '}
        <JournalRetentionExplainer>journal retention</JournalRetentionExplainer>{' '}
        ended.
      </>
    );
  }

  return (
    <>
      <JournalRetentionExplainer>Journal retention</JournalRetentionExplainer>{' '}
      is {formatDurations(retention)} after completion. It ended{' '}
      <DateTooltip date={retainedUntil} title="Journal retained until">
        {formatDurations(sinceRetentionEnd)}
      </DateTooltip>{' '}
      ago.
    </>
  );
}

export function JournalRemovedMessage({
  invocation,
}: {
  invocation: Invocation;
}) {
  return (
    <ContentPanelSection>
      <EmptyState
        icon={IconName.Trash}
        title="Journal is no longer stored"
        description={<RemovalReason invocation={invocation} />}
      />
    </ContentPanelSection>
  );
}
