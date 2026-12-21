import { useCallback } from 'react';
import {
  useListDeployments,
  useListDrainedDeployments,
  type DeploymentRole,
} from '@restate/data-access-admin-api-hooks';

export type DeploymentLifecycleStatus =
  | 'latest'
  | 'staged'
  | 'active'
  | 'drained';

export type DeploymentLifecycle = {
  status: DeploymentLifecycleStatus;
  latestFor: string[];
  newerFor: string[];
  olderFor: string[];
  servicesCount: number;
};

export const DEPLOYMENT_LIFECYCLE_ORDER: Record<
  DeploymentLifecycleStatus,
  number
> = {
  latest: 0,
  staged: 1,
  active: 2,
  drained: 3,
};

export function getDeploymentLifecycle(
  role: DeploymentRole | undefined,
  isDrained: boolean,
): DeploymentLifecycle {
  const latestFor = role?.latestFor ?? [];
  const newerFor = role?.newerFor ?? [];
  const olderFor = role?.olderFor ?? [];
  const servicesCount = latestFor.length + newerFor.length + olderFor.length;
  const status: DeploymentLifecycleStatus =
    newerFor.length > 0
      ? 'staged'
      : latestFor.length > 0
        ? 'latest'
        : isDrained
          ? 'drained'
          : 'active';
  return { status, latestFor, newerFor, olderFor, servicesCount };
}

export function getServiceLifecycle(
  role: DeploymentRole | undefined,
  service: string,
  isDrained: boolean,
): DeploymentLifecycle {
  const inService = (names?: string[]) =>
    names?.includes(service) ? [service] : [];
  return getDeploymentLifecycle(
    role && {
      latestFor: inService(role.latestFor),
      newerFor: inService(role.newerFor),
      olderFor: inService(role.olderFor),
    },
    isDrained,
  );
}

export function useDeploymentLifecycles() {
  const { data } = useListDeployments({ refetchOnMount: false });
  const {
    data: drainedDeploymentIds,
    isPending,
    isError,
    fetchStatus,
  } = useListDrainedDeployments();
  const roles = data?.roles;
  const getLifecycle = useCallback(
    (deploymentId: string) =>
      getDeploymentLifecycle(
        roles?.get(deploymentId),
        drainedDeploymentIds?.has(deploymentId) ?? false,
      ),
    [roles, drainedDeploymentIds],
  );
  const getServiceLifecycleOf = useCallback(
    (deploymentId: string, service: string) =>
      getServiceLifecycle(
        roles?.get(deploymentId),
        service,
        drainedDeploymentIds?.has(deploymentId) ?? false,
      ),
    [roles, drainedDeploymentIds],
  );
  return {
    getLifecycle,
    getServiceLifecycle: getServiceLifecycleOf,
    isPending: isPending && fetchStatus !== 'idle',
    isUnavailable: isError || (isPending && fetchStatus === 'idle'),
    isReady: Boolean(drainedDeploymentIds && roles),
  };
}
