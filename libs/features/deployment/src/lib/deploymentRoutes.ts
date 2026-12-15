import type { DeploymentServiceRoutes } from '@restate/data-access-admin-api-hooks';
import {
  useListDrainedDeployments,
  useServiceRoutes,
} from '@restate/data-access-admin-api-hooks';
import {
  getDeploymentLifecycleStatus,
  type DeploymentLifecycleStatus,
} from './DeploymentStatusBadge';

export type DeploymentRoutesSummary = {
  tags: string[];
  defaultServices: string[];
  servesDefault: boolean;
  isRouted: boolean;
};

export function summarizeDeploymentRoutes(
  routes?: ReadonlyMap<string, DeploymentServiceRoutes>,
): DeploymentRoutesSummary {
  const tags = new Set<string>();
  const defaultServices: string[] = [];
  for (const [service, { servesDefault, tags: serviceTags }] of routes ?? []) {
    if (servesDefault) defaultServices.push(service);
    serviceTags.forEach((tag) => tags.add(tag));
  }
  return {
    tags: [...tags].sort(),
    defaultServices: defaultServices.sort(),
    servesDefault: defaultServices.length > 0,
    isRouted: defaultServices.length > 0 || tags.size > 0,
  };
}

export function useDeploymentRoutes(deploymentId?: string) {
  const { byDeployment, isLoaded } = useServiceRoutes();
  return {
    ...summarizeDeploymentRoutes(
      deploymentId ? byDeployment.get(deploymentId) : undefined,
    ),
    services: deploymentId ? byDeployment.get(deploymentId) : undefined,
    isLoaded,
  };
}

export function useDeploymentLifecycleStatus({
  enabled = true,
}: { enabled?: boolean } = {}) {
  const { byDeployment, isLoaded } = useServiceRoutes();
  const { data: drainedDeploymentIds } = useListDrainedDeployments({
    enabled,
  });
  return (deploymentId: string): DeploymentLifecycleStatus => {
    const isDrained = Boolean(drainedDeploymentIds?.has(deploymentId));
    return getDeploymentLifecycleStatus({
      isRouted: isLoaded
        ? summarizeDeploymentRoutes(byDeployment.get(deploymentId)).isRouted
        : !isDrained,
      isDrained,
    });
  };
}
