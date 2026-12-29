import { useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { useLocation } from 'react-router';
import { useRestateContext } from '@restate/features-restate-context';
import { Icon, IconName } from '@restate/ui-icons';
import { useSidebar } from '@restate/ui-layout';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { HoverTooltip } from '@restate/ui-tooltip';
import { showsAllScopes } from '@restate/util-scope';
import { tv } from '@restate/util-styles';
import { ScopeMenu } from './ScopeMenu';
import { ShowAllScopes } from './ShowAllScopes';

const styles = tv({
  slots: {
    row: 'relative flex w-full min-w-0 flex-auto items-center rounded-xl border border-tint-subtle bg-surface/70 text-sm text-muted shadow-xs group-data-[collapsed=true]/sidebar:w-fit group-data-[collapsed=true]/sidebar:translate-x-[5px]',
    tooltip: 'absolute -inset-px',
    trigger:
      'h-full w-full rounded-xl outline-offset-2 outline-focus hover:bg-tint-subtle focus-visible:outline-2 aria-expanded:bg-tint-subtle pressed:bg-tint',
    content:
      'pointer-events-none relative flex min-w-0 flex-auto items-center p-0.5',
    iconBox: 'flex h-7 w-7 shrink-0 items-center justify-center',
    icon: 'h-4 w-4 shrink-0 text-subtle',
    name: 'ml-2 min-w-0 truncate group-data-[collapsed=true]/sidebar:hidden',
    alert:
      'ml-1.5 h-3.5 w-3.5 shrink-0 text-warning-subtle group-data-[collapsed=true]/sidebar:absolute group-data-[collapsed=true]/sidebar:-top-1 group-data-[collapsed=true]/sidebar:-right-1 group-data-[collapsed=true]/sidebar:ml-0',
    chevrons:
      'mr-1.5 ml-auto h-3.5 w-3.5 shrink-0 text-subtle group-data-[collapsed=true]/sidebar:hidden',
    clear:
      'pointer-events-auto mr-0.5 ml-auto shrink-0 group-data-[collapsed=true]/sidebar:hidden',
  },
  variants: {
    isApplied: {
      true: {
        row: 'border-tint bg-raised shadow-sm shadow-default/5',
        icon: 'text-accent',
        name: 'font-medium text-primary',
      },
    },
  },
});

export function ScopeSwitcher() {
  const { scope, baseUrl } = useRestateContext();
  const { pathname } = useLocation();
  const { isCollapsed } = useSidebar();
  const [isOpen, setIsOpen] = useState(false);
  const isIgnored = Boolean(scope) && showsAllScopes(baseUrl, pathname);
  const s = styles({ isApplied: Boolean(scope) && !isIgnored });
  const label = scope ? `Scope ${scope}` : 'All scopes';

  return (
    <li className={s.row()}>
      <HoverTooltip
        content={
          isIgnored ? `This page shows all scopes, not only ${scope}` : label
        }
        placement={isCollapsed ? 'right' : 'bottom'}
        disabled={isOpen || !(isCollapsed || isIgnored)}
        offset={isCollapsed ? 12 : 6}
        className={s.tooltip()}
      >
        <Popover isOpen={isOpen} onOpenChange={setIsOpen}>
          <PopoverTrigger>
            <AriaButton
              className={s.trigger()}
              aria-label={
                isIgnored ? `${label}, not applied on this page` : label
              }
            />
          </PopoverTrigger>
          <PopoverContent
            placement={isCollapsed ? 'right top' : 'bottom start'}
          >
            <ScopeMenu scope={scope} onOpen={() => setIsOpen(false)} />
          </PopoverContent>
        </Popover>
      </HoverTooltip>
      <div className={s.content()}>
        <span className={s.iconBox()}>
          <Icon name={IconName.Scope} className={s.icon()} />
        </span>
        <span className={s.name()}>{scope ?? 'All scopes'}</span>
        {isIgnored && (
          <Icon name={IconName.TriangleAlert} className={s.alert()} />
        )}
        {scope ? (
          <ShowAllScopes className={s.clear()} />
        ) : (
          <Icon name={IconName.ChevronsUpDown} className={s.chevrons()} />
        )}
      </div>
    </li>
  );
}
