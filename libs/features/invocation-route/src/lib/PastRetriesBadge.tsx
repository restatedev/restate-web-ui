import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import { formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import type { PastRetries } from './problemRows';

const styles = tv({
  base: 'mx-1 flex h-5 shrink-0 items-center gap-1 self-center rounded-md border border-warning bg-warning-subtle px-1.5 py-0 font-sans text-xs leading-none font-medium text-warning-strong tabular-nums hover:bg-warning/15',
  variants: {
    isExpanded: {
      true: 'border-warning-strong bg-warning/15',
      false: '',
    },
  },
});

export function PastRetriesBadge({
  retries,
  hasFailed,
  isExpanded,
  onToggle,
}: {
  retries: PastRetries;
  hasFailed: boolean;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const { count, lastMessage } = retries;
  const summary = `${
    count === 1
      ? '1 transient error'
      : `${formatNumber(count)} transient errors`
  } recorded before this step ${hasFailed ? 'failed' : 'completed'}`;
  return (
    <HoverTooltip
      content={
        <div className="flex max-w-xs flex-col gap-1 break-normal wrap-break-word">
          <span>{summary}</span>
          {lastMessage && (
            <span className="line-clamp-2 font-mono text-2xs opacity-75">
              {lastMessage}
            </span>
          )}
        </div>
      }
    >
      <Button
        variant="icon"
        onClick={onToggle}
        aria-label={summary}
        aria-expanded={isExpanded}
        className={styles({ isExpanded })}
      >
        <Icon name={IconName.Retry} size="xs" className="stroke-[2.25]" />
        {formatNumber(count)}
      </Button>
    </HoverTooltip>
  );
}
