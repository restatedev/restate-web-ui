import {
  getEndpoint,
  type Deployment,
} from '@restate/data-access-admin-api-spec';
import type { SortDescriptor } from 'react-aria-components';
import {
  DEPLOYMENT_LIFECYCLE_ORDER,
  type DeploymentLifecycleStatus,
} from '@restate/features-deployment';

export type DeploymentStatus = DeploymentLifecycleStatus;

export type OverviewDeployment = Deployment & {
  status: DeploymentStatus;
  routes: { servesDefault: boolean; tags: string[] };
};

export type OverviewDeploymentService = OverviewDeployment['services'][number];

export function sortDeployments(
  deployments: OverviewDeployment[],
  descriptor: SortDescriptor,
  invocationCounts?: Map<string, number>,
) {
  const { column, direction } = descriptor;
  const modifier = direction === 'descending' ? -1 : 1;

  return [...deployments].sort((a, b) => {
    switch (column) {
      case 'deployment':
        return (
          modifier * getDeploymentLabel(a).localeCompare(getDeploymentLabel(b))
        );
      case 'status':
        return (
          modifier *
          (DEPLOYMENT_LIFECYCLE_ORDER[a.status] -
            DEPLOYMENT_LIFECYCLE_ORDER[b.status])
        );
      case 'invocations':
        return (
          modifier *
          ((invocationCounts?.get(a.id) ?? 0) -
            (invocationCounts?.get(b.id) ?? 0))
        );
      case 'created_at':
        return (
          modifier *
          (new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        );
      default:
        return 0;
    }
  });
}

export function sortDeploymentServices(services: OverviewDeploymentService[]) {
  return [...services].sort(
    (a, b) => a.name.localeCompare(b.name) || b.revision - a.revision,
  );
}

function getDeploymentLabel(deployment: Deployment) {
  return getEndpoint(deployment) ?? deployment.id;
}
