import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { StatusDot } from '@restate/ui-loading';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';

const styles = tv({
  slots: {
    root: 'relative',
    icon: 'h-3.5 w-3.5',
    dot: 'pointer-events-none absolute top-0.5 right-0.5 flex',
  },
  variants: {
    isFetching: {
      true: { icon: 'animate-spin' },
      false: {},
    },
  },
});

export function getNewInvocationsLabel(count: number) {
  return `${formatNumber(count)} new ${formatPlurals(count, {
    one: 'invocation',
    other: 'invocations',
  })} since this list loaded. Refresh to show ${count === 1 ? 'it' : 'them'}`;
}

export function RefreshButton({
  isFetching,
  label,
  newCount,
  onClick,
}: {
  isFetching: boolean;
  label: string;
  newCount?: number;
  onClick: () => void;
}) {
  const s = styles({ isFetching });
  const hasNew = newCount !== undefined && newCount > 0 && !isFetching;
  const text = hasNew ? getNewInvocationsLabel(newCount) : label;
  return (
    <span className={s.root()}>
      <Tooltip>
        <TooltipTrigger>
          <Button
            type="button"
            variant="icon"
            aria-label={text}
            size="sm"
            onClick={onClick}
            disabled={isFetching}
          >
            <Icon name={IconName.Retry} className={s.icon()} />
          </Button>
        </TooltipTrigger>
        <TooltipContent size="sm">{text}</TooltipContent>
      </Tooltip>
      {hasNew && (
        <span aria-hidden className={s.dot()}>
          <StatusDot intent="info" size="xs" />
        </span>
      )}
    </span>
  );
}
