import { Badge } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { DropdownTrigger } from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';

const styles = tv({
  slots: {
    label: '@max-[23rem]/detail-tabs:sr-only',
    compact: 'hidden @max-[23rem]/detail-tabs:block',
    count: '',
    chevron: '@max-[23rem]/detail-tabs:hidden',
  },
  variants: {
    hasSelection: { false: { count: '@max-[23rem]/detail-tabs:hidden' } },
  },
});

export function BatchActionsTrigger({
  selectedCount = 0,
  countLabel,
  disabled,
}: {
  selectedCount?: number;
  countLabel?: string;
  disabled?: boolean;
}) {
  const hasSelection = selectedCount > 0;
  const s = styles({ hasSelection });
  return (
    <DropdownTrigger>
      <Button
        variant={hasSelection ? 'primary' : 'ghost'}
        size="lg"
        disabled={disabled}
      >
        <span className={s.label()}>Actions</span>
        <Icon name={IconName.Ellipsis} size="sm" className={s.compact()} />
        {(hasSelection || countLabel) && (
          <Badge
            size="xs"
            className={s.count()}
            intent={hasSelection ? 'neutral' : 'info'}
          >
            {hasSelection ? selectedCount : countLabel}
          </Badge>
        )}
        <Icon
          name={IconName.ChevronsUpDown}
          size="sm"
          tone="dimmed"
          className={s.chevron()}
        />
      </Button>
    </DropdownTrigger>
  );
}
