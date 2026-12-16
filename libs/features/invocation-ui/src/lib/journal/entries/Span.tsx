import { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { Icon, IconName } from '@restate/ui-icons';
import { Ellipsis } from '@restate/ui-loading';
import { HoverTooltip } from '@restate/ui-tooltip';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { EntryProps } from './types';
import { Failure } from '../Failure';
import { getFailureClassName, useIsFit } from '../fitRows';
import { useJournalEntriesContext } from '../JournalContext';
import { StepLabel } from './StepLabel';

type SpanEntry = Extract<
  JournalEntryV2,
  { type?: 'Span'; category?: 'command' }
>;

const styles = tv({
  base: 'mr-2 flex min-w-0 items-center gap-1.5',
});

function plural(count: number, word: string) {
  return `${formatNumber(count)} ${formatPlurals(count, { one: word, other: `${word}s` })}`;
}

function describeCommits(inside: number, after: number) {
  if (inside && after) {
    return `${plural(inside, 'commit')} in this step and ${after} right after it`;
  }
  if (inside) {
    return `${plural(inside, 'commit')} in this step`;
  }
  return `${plural(after, 'commit')} right after this step ended`;
}

function CommitMarker({
  inside = 0,
  after = 0,
}: {
  inside?: number;
  after?: number;
}) {
  const total = inside + after;
  if (!total) {
    return null;
  }
  const description = `Wrote to the database: ${describeCommits(inside, after)}.`;
  return (
    <HoverTooltip content={description} className="flex shrink-0">
      <span
        className="inline-flex items-center gap-0.5 text-2xs text-subtle tabular-nums"
        role="img"
        aria-label={description}
      >
        <Icon name={IconName.Database} size="xs" tone="subtle" />
        {total > 1 && total}
      </span>
    </HoverTooltip>
  );
}

export function Span({ entry }: EntryProps<SpanEntry>) {
  const isFit = useIsFit();
  const message = entry.resultType === 'failure' ? entry.error?.message : '';
  const { detail } = useJournalEntriesContext();
  const hasCommits =
    !detail.commits && Boolean(entry.commits || entry.commitsAfter);
  return (
    <div className={styles()}>
      <StepLabel>{entry.name || 'Unnamed step'}</StepLabel>
      {entry.isPending && <Ellipsis />}
      {hasCommits && (
        <CommitMarker inside={entry.commits} after={entry.commitsAfter} />
      )}
      {message && (
        <Failure
          message={message}
          restate_code={entry.error?.restateCode}
          className={getFailureClassName(isFit, message)}
        />
      )}
    </div>
  );
}
