import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { LatestBadge, StagedBadge } from './RoleBadges';
import { useSupportsDeploymentVersions } from './useSupportsDeploymentVersions';

export function ServiceRevisionLabel({
  deploymentId,
  service,
}: {
  deploymentId: string;
  service: string;
}) {
  const supportsVersions = useSupportsDeploymentVersions();
  const { data } = useListDeployments({ refetchOnMount: false });
  const role = data?.roles?.get(deploymentId);
  if (!supportsVersions) {
    return null;
  }
  if (role?.latestFor.includes(service)) {
    return <LatestBadge />;
  }
  if (role?.newerFor.includes(service)) {
    return <StagedBadge />;
  }
  return null;
}
