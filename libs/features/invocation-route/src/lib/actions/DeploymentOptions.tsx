import {
  type ListDeploymentsData,
  useServiceRoutes,
} from '@restate/data-access-admin-api-hooks';
import type {
  Deployment,
  Invocation,
} from '@restate/data-access-admin-api-spec';
import {
  DeploymentRoutesBadges,
  resolveDeploymentEndpoint,
  Revision,
} from '@restate/features-deployment';
import { useRestateContext } from '@restate/features-restate-context';
import { Badge } from '@restate/ui-badge';
import { Icon, IconName } from '@restate/ui-icons';
import { ListBoxItem } from '@restate/ui-listbox';

export type DeploymentOption = {
  revision: number;
  deployment: Deployment;
  isCurrent: boolean;
  isPrimary: boolean;
  isLatest: boolean;
  servesDefault: boolean;
  tags: string[];
};

export function useDeploymentOptions(
  invocation: Invocation | undefined,
  listDeployments: ListDeploymentsData,
) {
  const { supportsDeploymentTags } = useRestateContext();
  const { byService, byDeployment } = useServiceRoutes();
  const serviceName = String(invocation?.target_service_name);
  const service = listDeployments?.services.get(serviceName);
  const routes = byService.get(serviceName);
  const showsRoutes =
    supportsDeploymentTags || Boolean(routes?.taggedRoutes.size);
  const tagRoute = invocation?.deployment_tag
    ? routes?.taggedRoutes.get(invocation.deployment_tag)
    : undefined;
  const routedDeploymentId = (tagRoute ?? routes?.defaultRoute)?.deploymentId;
  const latestRevision = service?.sortedRevisions.at(0);

  const options = Object.entries(service?.deployments ?? {})
    .flatMap(([revision, deploymentIds]) =>
      deploymentIds.flatMap((deploymentId) => {
        const deployment = listDeployments?.deployments.get(deploymentId);
        return deployment ? [{ revision: Number(revision), deployment }] : [];
      }),
    )
    .filter(({ deployment }) => {
      const protocol = invocation?.pinned_service_protocol_version;
      return protocol
        ? deployment.min_protocol_version <= protocol &&
            deployment.max_protocol_version >= protocol
        : true;
    })
    .map(({ revision, deployment }): DeploymentOption => {
      const serviceRoutes = byDeployment.get(deployment.id)?.get(serviceName);
      const isLatest = revision === latestRevision;
      return {
        revision,
        deployment,
        isCurrent: deployment.id === invocation?.pinned_deployment_id,
        isPrimary: routedDeploymentId
          ? deployment.id === routedDeploymentId
          : isLatest,
        isLatest,
        servesDefault: serviceRoutes?.servesDefault ?? false,
        tags: serviceRoutes?.tags ?? [],
      };
    });

  return {
    options,
    primary: options.find(({ isPrimary }) => isPrimary),
    showsRoutes,
  };
}

export function DeploymentOptionItem({
  option,
  value,
  showsRoutes,
}: {
  option: DeploymentOption;
  value: string;
  showsRoutes: boolean;
}) {
  const { tunnel } = useRestateContext();
  const { revision, deployment, isCurrent, isLatest, servesDefault, tags } =
    option;
  const {
    endpoint: deploymentEndpoint,
    isTunnel,
    tunnelName,
    icon,
  } = resolveDeploymentEndpoint(deployment, tunnel);

  return (
    <ListBoxItem className="w-full max-w-xl" value={value}>
      <div className="flex w-full min-w-0 flex-auto items-center gap-2 truncate">
        <div className="h-6 w-6 shrink-0 rounded-md border bg-surface shadow-xs">
          <Icon name={icon} tone="subtle" className="h-full w-full p-1" />
        </div>
        {isTunnel && (
          <Badge
            size="xs"
            mono
            className="max-w-fit min-w-0 grow basis-[12ch] rounded-sm py-0.5 text-2xs leading-3 font-medium"
          >
            <Icon name={IconName.AtSign} size="xs" className="mr-0.5" />
            <div className="w-full truncate">{tunnelName}</div>
          </Badge>
        )}
        <div className="max-w-fit min-w-0 grow basis-full truncate">
          {deploymentEndpoint}
        </div>
        {isCurrent && (
          <Badge size="xs" intent="info">
            Current
          </Badge>
        )}
        {showsRoutes ? (
          <DeploymentRoutesBadges
            servesDefault={servesDefault}
            tags={tags}
            className="shrink-0 flex-nowrap"
          />
        ) : (
          isLatest &&
          !isCurrent && (
            <Badge size="xs" intent="info">
              Latest
            </Badge>
          )
        )}
        <Revision revision={revision} className="z-2 ml-auto bg-surface" />
      </div>
    </ListBoxItem>
  );
}
