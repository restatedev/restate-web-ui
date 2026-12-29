import { Button } from 'react-aria-components';
import { Icon, IconName } from '@restate/ui-icons';
import { sidebarButtonStyles, useSidebar } from '@restate/ui-layout';
import { HoverTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { useCommandPalette } from './CommandPaletteProvider';

const styles = {
  ...sidebarButtonStyles(),
  kbd: tv({
    base: 'mr-1 shrink-0 rounded-md border bg-surface px-1 font-sans text-2xs leading-5 text-subtle transition-opacity duration-300 group-data-[collapsed=true]/sidebar:hidden',
  }),
};

export function CommandPaletteTrigger() {
  const { open, shortcut } = useCommandPalette();
  const { isCollapsed } = useSidebar();
  return (
    <li className="mb-1.5 flex flex-col">
      <HoverTooltip
        content={`Search ${shortcut}`}
        placement="right"
        disabled={!isCollapsed}
        offset={12}
      >
        <Button onPress={open} className={styles.button()}>
          <span className={styles.iconBox()}>
            <Icon name={IconName.Search} size="md" tone="subtle" />
          </span>
          <span className={styles.label()}>Search</span>
          <kbd className={styles.kbd()}>{shortcut}</kbd>
        </Button>
      </HoverTooltip>
    </li>
  );
}
