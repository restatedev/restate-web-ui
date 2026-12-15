import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@restate/ui-tooltip';

export interface ClearFiltersButtonProps {
  onClear: () => void;
  label?: string;
}

export function ClearFiltersButton({
  onClear,
  label = 'Clear all filters',
}: ClearFiltersButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger>
        <Button
          type="button"
          variant="icon"
          size="sm"
          aria-label={label}
          onClick={onClear}
        >
          <Icon name={IconName.X} size="sm" tone="muted" />
        </Button>
      </TooltipTrigger>
      <TooltipContent size="sm">{label}</TooltipContent>
    </Tooltip>
  );
}
