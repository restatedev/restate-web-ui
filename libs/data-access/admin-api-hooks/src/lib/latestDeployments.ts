import type {
  Deployment,
  DeploymentId,
  Revision,
  ServiceName,
} from '@restate/data-access-admin-api-spec';

export type ListDeploymentsServiceData = {
  deployments: Record<Revision, DeploymentId[]>;
  sortedRevisions: number[];
  revisionsSet: Set<number>;
  latestRevision?: number;
  latestDeploymentId?: DeploymentId;
};

export type DeploymentRole = {
  latestFor: ServiceName[];
  newerFor: ServiceName[];
  olderFor: ServiceName[];
};

export type ListDeploymentsDataValue = {
  services: Map<ServiceName, ListDeploymentsServiceData>;
  deployments: Map<DeploymentId, Deployment>;
  sortedServiceNames: ServiceName[];
  roles?: Map<DeploymentId, DeploymentRole>;
};

export type LatestServiceDeployment = {
  deployment_id?: string | null;
  revision?: number | null;
};

export type LatestDeploymentsSource = {
  isCatalogReady: boolean;
  canGuessHighest: boolean;
};

const latestCache = new WeakMap<
  ListDeploymentsDataValue,
  {
    latestByService: ReadonlyMap<ServiceName, LatestServiceDeployment>;
    isCatalogReady: boolean;
    canGuessHighest: boolean;
    result: ListDeploymentsDataValue;
  }
>();

export function withLatestDeployments(
  data: ListDeploymentsDataValue | undefined,
  latestByService: ReadonlyMap<ServiceName, LatestServiceDeployment>,
  { isCatalogReady, canGuessHighest }: LatestDeploymentsSource,
): ListDeploymentsDataValue | undefined {
  if (!data) {
    return data;
  }
  const cached = latestCache.get(data);
  if (
    cached &&
    cached.latestByService === latestByService &&
    cached.isCatalogReady === isCatalogReady &&
    cached.canGuessHighest === canGuessHighest
  ) {
    return cached.result;
  }
  const result = computeLatestDeployments(data, latestByService, {
    isCatalogReady,
    canGuessHighest,
  });
  latestCache.set(data, {
    latestByService,
    isCatalogReady,
    canGuessHighest,
    result,
  });
  return result;
}

function computeLatestDeployments(
  data: ListDeploymentsDataValue,
  latestByService: ReadonlyMap<ServiceName, LatestServiceDeployment>,
  { isCatalogReady, canGuessHighest }: LatestDeploymentsSource,
): ListDeploymentsDataValue {
  let isComplete = true;

  const services = new Map<ServiceName, ListDeploymentsServiceData>();
  const roles = new Map<DeploymentId, DeploymentRole>();
  const roleOf = (id: DeploymentId) => {
    let role = roles.get(id);
    if (!role) {
      role = { latestFor: [], newerFor: [], olderFor: [] };
      roles.set(id, role);
    }
    return role;
  };

  for (const [serviceName, serviceData] of data.services) {
    const fromServer = isCatalogReady
      ? latestByService.get(serviceName)
      : undefined;
    const serverRevision = fromServer?.revision ?? undefined;
    const serverDeploymentId = fromServer?.deployment_id ?? undefined;
    const isKnown =
      !canGuessHighest &&
      serverRevision !== undefined &&
      serverDeploymentId !== undefined &&
      serviceData.deployments[serverRevision]?.includes(serverDeploymentId);
    if (!isKnown && !canGuessHighest) {
      isComplete = false;
      services.set(serviceName, serviceData);
      continue;
    }
    const latestRevision = isKnown
      ? serverRevision
      : serviceData.sortedRevisions[0];
    const latestDeploymentId = isKnown
      ? serverDeploymentId
      : latestRevision !== undefined
        ? serviceData.deployments[latestRevision]?.[0]
        : undefined;

    services.set(serviceName, {
      ...serviceData,
      latestRevision,
      latestDeploymentId,
    });

    if (latestRevision === undefined) {
      continue;
    }
    for (const revision of serviceData.sortedRevisions) {
      for (const id of serviceData.deployments[revision] ?? []) {
        const role = roleOf(id);
        if (id === latestDeploymentId) {
          role.latestFor.push(serviceName);
        } else if (revision > latestRevision) {
          role.newerFor.push(serviceName);
        } else {
          role.olderFor.push(serviceName);
        }
      }
    }
  }

  return { ...data, services, roles: isComplete ? roles : undefined };
}

export function isNewerThanLatest(role?: DeploymentRole) {
  return Boolean(role && role.newerFor.length > 0);
}

export function isUnusedDeployment(role?: DeploymentRole) {
  return Boolean(
    role && role.latestFor.length === 0 && role.newerFor.length === 0,
  );
}
