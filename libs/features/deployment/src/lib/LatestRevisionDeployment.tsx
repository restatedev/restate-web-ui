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
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { Deployment } from './Deployment';
import { Revision } from './Revision';
import { ServiceRevisionLabel } from './ServiceRevisionLabel';
import { deploymentHref } from '@restate/util-panel';
import { useRestateContext } from '@restate/features-restate-context';

export function useDeploymentPairs(serviceName: string) {
  const { data } = useListDeployments({ refetchOnMount: false });
  const serviceData = data?.services.get(serviceName);
  if (!serviceData) return { pairs: [], latest: undefined };

  const { sortedRevisions, deployments, latestDeploymentId } = serviceData;
  const pairs = sortedRevisions.flatMap((rev) =>
    (deployments[rev] ?? []).map((id) => ({ id, revision: rev })),
  );
  return {
    pairs,
    latest: pairs.find(({ id }) => id === latestDeploymentId) ?? pairs[0],
  };
}

export function LatestRevisionDeployment({
  serviceName,
}: {
  serviceName: string;
}) {
  const { latest } = useDeploymentPairs(serviceName);
  if (!latest) return null;

  return (
    <Deployment
      deploymentId={latest.id}
      showEndpointCopyButton
      className="mr-[calc(-0.5rem+2px)] min-w-0 [&_a]:mr-0 [&_a>svg]:hidden [&_div:has(+a)]:mr-0 @max-[85rem]/hero:[&_div:has(>svg)]:mr-3.5"
    />
  );
}

export function AllRevisions({ serviceName }: { serviceName: string }) {
  const { baseUrl } = useRestateContext();
  const { pairs, latest } = useDeploymentPairs(serviceName);
  if (!latest) return null;

  return (
    <Dropdown>
      <DropdownTrigger>
        <Button
          variant="icon"
          className="relative inline-flex items-center gap-1 rounded-xl px-1 py-0.5 text-0.5xs hover:bg-tint-subtle"
        >
          <Revision revision={latest.revision} />
          <Icon name={IconName.ChevronsUpDown} size="sm" tone="subtle" />
        </Button>
      </DropdownTrigger>
      <DropdownPopover>
        <DropdownSection title="Revisions">
          <DropdownMenu aria-label={`Deployments for ${serviceName}`}>
            {pairs.map(({ id, revision }) => (
              <DropdownItem
                key={id}
                href={deploymentHref(baseUrl, { deployment: id })}
                value={id}
              >
                <div className="flex min-w-0 flex-auto items-center gap-1.5">
                  <Deployment
                    deploymentId={id}
                    showLink={false}
                    className="min-w-0 flex-auto [&_.badge]:bg-tint-subtle [&>*]:text-inherit"
                  />
                  <ServiceRevisionLabel
                    deploymentId={id}
                    service={serviceName}
                  />
                  <Revision revision={revision} className="text-inherit" />
                </div>
              </DropdownItem>
            ))}
          </DropdownMenu>
        </DropdownSection>
      </DropdownPopover>
    </Dropdown>
  );
}
