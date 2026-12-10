import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';

const styles = tv({
  slots: {
    button:
      'flex shrink-0 items-center gap-1.5 self-end rounded-lg p-0.5 px-2 text-0.5xs',
    icon: 'aspect-square opacity-70',
  },
});

export interface ClearFiltersButtonProps {
  onClear: () => void;
}

export function ClearFiltersButton({ onClear }: ClearFiltersButtonProps) {
  const s = styles();
  return (
    <Button variant="secondary" className={s.button()} onClick={onClear}>
      <Icon name={IconName.X} size="sm" className={s.icon()} />
      Clear filters
    </Button>
  );
}
