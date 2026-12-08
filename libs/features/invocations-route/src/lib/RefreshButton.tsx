import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';

const iconStyles = tv({
  base: 'h-3.5 w-3.5',
  variants: {
    isFetching: {
      true: 'animate-spin',
      false: '',
    },
  },
});

export function RefreshButton({
  isFetching,
  label,
  onClick,
}: {
  isFetching: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button
          type="button"
          variant="icon"
          aria-label={label}
          size="sm"
          onClick={onClick}
          disabled={isFetching}
        >
          <Icon name={IconName.Retry} className={iconStyles({ isFetching })} />
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">{label}</TooltipContent>
    </Tooltip>
  );
}

export function NewInvocationsButton({
  count,
  onClick,
}: {
  count: number;
  onClick: () => void;
}) {
  const label = `${formatNumber(count)} new ${formatPlurals(count, {
    one: 'invocation',
    other: 'invocations',
  })} since this list loaded. Refresh to show ${count === 1 ? 'it' : 'them'}.`;
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button
          type="button"
          variant="secondary"
          size="xs"
          aria-label={label}
          onClick={onClick}
        >
          +{formatNumber(count, true)} new
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">{label}</TooltipContent>
    </Tooltip>
  );
}
