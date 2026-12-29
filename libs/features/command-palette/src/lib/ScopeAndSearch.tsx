import { useRestateContext } from '@restate/features-restate-context';
import {
  scopeRowStyles,
  ScopeSwitcher,
} from '@restate/features-scope-switcher';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { HoverTooltip } from '@restate/ui-tooltip';
import { useIsFeatureFlagEnabled } from '@restate/util-feature-flag';
import { tv } from '@restate/util-styles';
import { useCommandPalette } from './CommandPaletteProvider';
import { CommandPaletteTrigger } from './CommandPaletteTrigger';

const styles = tv({
  slots: {
    root: 'mb-1.5',
    row: 'flex gap-1.5 group-data-[collapsed=true]/sidebar:flex-col',
    search: 'shrink-0 group-data-[collapsed=true]/sidebar:translate-x-[5px]',
    searchButton: 'w-8.5 justify-center p-0',
    hint: 'flex items-center gap-2',
    kbd: 'rounded-sm bg-inverse-emphasis px-1.5 font-sans text-inverse-muted',
  },
})();

export function ScopeAndSearch() {
  const isEnabled = useIsFeatureFlagEnabled('FEATURE_SCOPE_SWITCHER');
  const { scope } = useRestateContext();
  const { open, shortcut } = useCommandPalette();
  if (!isEnabled && !scope) return <CommandPaletteTrigger />;

  return (
    <li className={styles.root()}>
      <ul className={styles.row()}>
        <ScopeSwitcher />
        <li className={styles.search()}>
          <HoverTooltip
            content={
              <span className={styles.hint()}>
                Search
                <kbd className={styles.kbd()}>{shortcut}</kbd>
              </span>
            }
            delay={0}
            placement="right"
            offset={12}
          >
            <Button
              variant="secondary"
              onClick={open}
              aria-label="Search"
              className={scopeRowStyles.button({
                className: styles.searchButton(),
              })}
            >
              <Icon
                name={IconName.Search}
                size="md"
                className={scopeRowStyles.icon()}
              />
            </Button>
          </HoverTooltip>
        </li>
      </ul>
    </li>
  );
}
