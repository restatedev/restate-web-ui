import { useState } from 'react';
import { useLocation } from 'react-router';
import { useRestateContext } from '@restate/features-restate-context';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { useSidebar } from '@restate/ui-layout';
import { Link } from '@restate/ui-link';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { HoverTooltip } from '@restate/ui-tooltip';
import { showsAllScopes } from '@restate/util-scope';
import { tv } from '@restate/util-styles';
import { ScopeMenu } from './ScopeMenu';
import { scopeRowStyles } from './scopeRowStyles';
import { useScopeHref } from './useScopeHref';

const styles = tv({
  slots: {
    row: 'relative flex min-w-0 flex-auto group-data-[collapsed=true]/sidebar:w-fit group-data-[collapsed=true]/sidebar:translate-x-[5px]',
    tooltip: 'flex min-w-0 flex-auto',
    trigger:
      'w-full min-w-0 gap-2 py-0 pr-2.5 pl-0.5 text-left group-data-[collapsed=true]/sidebar:w-8.5 group-data-[collapsed=true]/sidebar:pr-0.5',
    iconBox: 'flex h-7 w-7 shrink-0 items-center justify-center',
    icon: '',
    name: 'min-w-0 truncate group-data-[collapsed=true]/sidebar:hidden',
    notApplied: '-ml-0.5 group-data-[collapsed=true]/sidebar:hidden',
    chevrons: 'ml-auto group-data-[collapsed=true]/sidebar:hidden',
    clear:
      'absolute top-1/2 right-1 h-6.5 w-6.5 -translate-y-1/2 rounded-lg group-data-[collapsed=true]/sidebar:hidden',
  },
  variants: {
    hasScope: { true: { trigger: 'pr-9', name: 'pb-0.5' } },
    isApplied: {
      true: {
        name: 'font-medium text-primary',
        icon: 'text-scope group-hover/scope-row:text-scope',
      },
    },
  },
});

export function ScopeSwitcher() {
  const { scope, baseUrl } = useRestateContext();
  const { pathname } = useLocation();
  const getScopeHref = useScopeHref();
  const { isCollapsed } = useSidebar();
  const [isOpen, setIsOpen] = useState(false);
  const hasScope = Boolean(scope);
  const isIgnored = hasScope && showsAllScopes(baseUrl, pathname);
  const isApplied = hasScope && !isIgnored;
  const s = styles({ hasScope, isApplied });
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
            <Button
              variant="frosted"
              className={scopeRowStyles.button({ className: s.trigger() })}
              aria-label={
                isIgnored ? `${label}, not applied on this page` : label
              }
            >
              <span className={s.iconBox()}>
                <Icon
                  name={IconName.Scope}
                  size="md"
                  className={scopeRowStyles.icon({ className: s.icon() })}
                />
              </span>
              <span className={s.name()}>{scope ?? 'All scopes'}</span>
              {isIgnored && (
                <Icon
                  name={IconName.CircleAlert}
                  size="sm"
                  className={scopeRowStyles.icon({ className: s.notApplied() })}
                />
              )}
              {!hasScope && (
                <Icon
                  name={IconName.ChevronsUpDown}
                  size="sm"
                  className={scopeRowStyles.icon({ className: s.chevrons() })}
                />
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            placement={isCollapsed ? 'right top' : 'bottom start'}
          >
            <ScopeMenu scope={scope} onOpen={() => setIsOpen(false)} />
          </PopoverContent>
        </Popover>
      </HoverTooltip>
      {hasScope && (
        <Link
          variant="icon"
          href={getScopeHref()}
          preserveQueryParams={false}
          aria-label="Show all scopes"
          className={s.clear()}
        >
          <Icon name={IconName.X} size="xs" />
        </Link>
      )}
    </li>
  );
}
