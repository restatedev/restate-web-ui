import {
  Dropdown,
  DropdownTrigger,
  DropdownPopover,
  DropdownMenu,
  DropdownItem,
  DropdownSection,
} from '@restate/ui-dropdown';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import {
  getPrimaryServiceRoute,
  useListDeployments,
  useServiceRoutes,
} from '@restate/data-access-admin-api-hooks';
import { Deployment } from './Deployment';
import { Revision } from './Revision';
import { deploymentHref } from '@restate/util-panel';
import { useRestateContext } from '@restate/features-restate-context';
import { tv } from '@restate/util-styles';
import {
  DeploymentRoutesBadges,
  DeploymentTagBadge,
} from './DeploymentRoutesBadges';

export type ServiceRevisionItem = {
  id: string;
  revision: number;
  servesDefault: boolean;
  tags: string[];
};

function routeRank({ servesDefault, tags }: ServiceRevisionItem) {
  if (servesDefault) return 0;
  return tags.length > 0 ? 1 : 2;
}

export function sortServiceRevisions(items: ServiceRevisionItem[]) {
  return [...items].sort(
    (a, b) => routeRank(a) - routeRank(b) || b.revision - a.revision,
  );
}

export function useServiceRevisions(serviceName: string) {
  const { data } = useListDeployments({ refetchOnMount: false });
  const { byService, byDeployment } = useServiceRoutes();
  const serviceData = data?.services.get(serviceName);
  const routes = byService.get(serviceName);
  const items = sortServiceRevisions(
    (serviceData?.sortedRevisions ?? []).flatMap((revision) =>
      (serviceData?.deployments[revision] ?? []).map((id) => {
        const serviceRoutes = byDeployment.get(id)?.get(serviceName);
        return {
          id,
          revision,
          servesDefault: serviceRoutes?.servesDefault ?? false,
          tags: serviceRoutes?.tags ?? [],
        };
      }),
    ),
  );
  const primaryDeploymentId =
    getPrimaryServiceRoute(routes)?.target.deploymentId;
  const primary =
    items.find(({ id }) => id === primaryDeploymentId) ??
    (serviceData?.sortedRevisions[0] !== undefined
      ? items.find(
          ({ revision }) => revision === serviceData.sortedRevisions[0],
        )
      : undefined);
  const hasTags = items.some(({ tags }) => tags.length > 0);

  return {
    items,
    primary,
    hasTags,
    hasDefaultRoute: Boolean(routes?.defaultRoute) || !routes,
  };
}

const noDefaultStyles = tv({
  base: 'shrink-0 text-2xs whitespace-nowrap text-muted',
});

export function LatestRevisionDeployment({
  serviceName,
}: {
  serviceName: string;
}) {
  const { primary, hasTags, hasDefaultRoute } =
    useServiceRevisions(serviceName);
  if (!primary) return null;

  return (
    <>
      <Deployment
        deploymentId={primary.id}
        showEndpointCopyButton
        className="mr-[calc(-0.5rem+2px)] min-w-0 [&_a]:mr-0 [&_a>svg]:hidden [&_div:has(+a)]:mr-0 @max-[85rem]/hero:[&_div:has(>svg)]:mr-3.5"
      />
      {hasTags &&
        (hasDefaultRoute ? (
          <DeploymentRoutesBadges
            servesDefault={primary.servesDefault}
            tags={primary.tags}
            maxVisible={1}
            className="shrink-0 flex-nowrap"
          />
        ) : (
          <>
            <span className={noDefaultStyles()}>No default</span>
            {primary.tags[0] && <DeploymentTagBadge tag={primary.tags[0]} />}
          </>
        ))}
    </>
  );
}

export function AllRevisions({ serviceName }: { serviceName: string }) {
  const { baseUrl } = useRestateContext();
  const { items, primary, hasTags } = useServiceRevisions(serviceName);
  if (!primary) return null;

  return (
    <Dropdown>
      <DropdownTrigger>
        <Button
          variant="icon"
          className="relative inline-flex items-center gap-1 rounded-xl px-1 py-0.5 text-0.5xs hover:bg-tint-subtle"
        >
          <Revision revision={primary.revision} />
          <Icon name={IconName.ChevronsUpDown} size="sm" tone="subtle" />
        </Button>
      </DropdownTrigger>
      <DropdownPopover>
        <DropdownSection title="Revisions">
          <DropdownMenu aria-label={`Deployments for ${serviceName}`}>
            {items.map(({ id, revision, servesDefault, tags }) => (
              <DropdownItem
                key={id}
                href={deploymentHref(baseUrl, { deployment: id })}
                value={id}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Deployment
                    deploymentId={id}
                    revision={revision}
                    showLink={false}
                    className="min-w-0 flex-auto [&_.badge]:bg-tint-subtle [&>*]:text-inherit"
                  />
                  {hasTags && (
                    <DeploymentRoutesBadges
                      servesDefault={servesDefault}
                      tags={tags}
                      className="shrink-0 flex-nowrap"
                    />
                  )}
                </div>
              </DropdownItem>
            ))}
          </DropdownMenu>
        </DropdownSection>
      </DropdownPopover>
    </Dropdown>
  );
}
