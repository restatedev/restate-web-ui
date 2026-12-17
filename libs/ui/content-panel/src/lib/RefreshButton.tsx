import { Button, type ButtonSize } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

const iconStyles = tv({
  base: 'h-3.5 w-3.5',
  variants: {
    isFetching: {
      true: 'motion-safe:animate-spin',
      false: '',
    },
  },
});

export function RefreshButton({
  isFetching,
  label,
  busyLabel = label,
  size = 'lg',
  onClick,
}: {
  isFetching: boolean;
  label: string;
  busyLabel?: string;
  size?: ButtonSize;
  onClick: () => void;
}) {
  const title = isFetching ? busyLabel : label;
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button
          type="button"
          variant="icon"
          aria-label={title}
          aria-busy={isFetching}
          size={size}
          onClick={onClick}
          disabled={isFetching}
        >
          <Icon name={IconName.Retry} className={iconStyles({ isFetching })} />
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">{title}</TooltipContent>
    </Tooltip>
  );
}
