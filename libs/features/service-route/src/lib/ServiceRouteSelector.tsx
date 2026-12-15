import type { ServiceRoutes } from '@restate/data-access-admin-api-hooks';
import {
  DefaultRouteBadge,
  DeploymentTagBadge,
  Revision,
} from '@restate/features-deployment';
import { Button } from '@restate/ui-button';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownPopover,
  DropdownSection,
  DropdownTrigger,
} from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { SERVICE_TAG_QUERY_PARAM } from '@restate/util-panel';
import { tv } from '@restate/util-styles';
import { useSearchParams } from 'react-router';

const DEFAULT_ROUTE = '__default__';

const styles = tv({
  slots: {
    trigger: 'flex items-center gap-1',
    item: 'flex min-w-0 flex-auto items-center justify-between gap-3',
  },
});

export function ServiceRouteSelector({
  routes,
  selectedTag,
}: {
  routes: ServiceRoutes;
  selectedTag?: string;
}) {
  const [, setSearchParams] = useSearchParams();
  const { trigger, item } = styles();
  const tags = [...routes.taggedRoutes.keys()].sort();

  return (
    <Dropdown>
      <DropdownTrigger>
        <Button
          variant="secondary"
          size="xs"
          className={trigger()}
          aria-label={
            selectedTag
              ? `Deployment tag ${selectedTag}, change route`
              : 'Default route, change route'
          }
        >
          {selectedTag ? (
            <DeploymentTagBadge tag={selectedTag} />
          ) : (
            <DefaultRouteBadge />
          )}
          <Icon name={IconName.ChevronsUpDown} size="sm" tone="subtle" />
        </Button>
      </DropdownTrigger>
      <DropdownPopover>
        <DropdownSection title="Routes">
          <DropdownMenu
            selectable
            selectedItems={[selectedTag ?? DEFAULT_ROUTE]}
            onSelect={(value) =>
              setSearchParams(
                (old) => {
                  if (value === DEFAULT_ROUTE) {
                    old.delete(SERVICE_TAG_QUERY_PARAM);
                  } else {
                    old.set(SERVICE_TAG_QUERY_PARAM, value);
                  }
                  return old;
                },
                { preventScrollReset: true },
              )
            }
          >
            {routes.defaultRoute && (
              <DropdownItem value={DEFAULT_ROUTE}>
                <span className={item()}>
                  <DefaultRouteBadge />
                  <Revision revision={routes.defaultRoute.revision} />
                </span>
              </DropdownItem>
            )}
            {tags.map((tag) => (
              <DropdownItem key={tag} value={tag}>
                <span className={item()}>
                  <DeploymentTagBadge tag={tag} />
                  <Revision
                    revision={routes.taggedRoutes.get(tag)?.revision ?? 0}
                  />
                </span>
              </DropdownItem>
            ))}
          </DropdownMenu>
        </DropdownSection>
      </DropdownPopover>
    </Dropdown>
  );
}
