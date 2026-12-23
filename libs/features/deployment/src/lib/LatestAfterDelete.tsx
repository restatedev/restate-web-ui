import type { ListDeploymentsDataValue } from '@restate/data-access-admin-api-hooks';
import type { DeploymentId } from '@restate/data-access-admin-api-spec';
import { useRestateContext } from '@restate/features-restate-context';
import { formatList } from '@restate/util-intl';
import { deploymentName } from './deploymentLabel';

export function getLatestAfterDelete(
  data: ListDeploymentsDataValue | undefined,
  deletedIds: DeploymentId[],
) {
  const deleted = new Set(deletedIds);
  const nextLatest = new Map<DeploymentId, string[]>();
  const leftEmpty: string[] = [];
  for (const [name, service] of data?.services ?? []) {
    if (
      !service.latestDeploymentId ||
      !deleted.has(service.latestDeploymentId)
    ) {
      continue;
    }
    const nextId = service.sortedRevisions
      .flatMap((revision) => service.deployments[revision] ?? [])
      .find((id) => !deleted.has(id));
    if (!nextId) {
      leftEmpty.push(name);
      continue;
    }
    nextLatest.set(nextId, [...(nextLatest.get(nextId) ?? []), name]);
  }
  return { nextLatest, leftEmpty: leftEmpty.sort() };
}

export function LatestAfterDeleteItems({
  data,
  nextLatest,
  leftEmpty,
}: ReturnType<typeof getLatestAfterDelete> & {
  data?: ListDeploymentsDataValue;
}) {
  const { tunnel } = useRestateContext();
  return (
    <>
      {Array.from(nextLatest).map(([nextId, services]) => (
        <li key={nextId}>
          <span className="font-medium text-secondary">
            {deploymentName(data?.deployments.get(nextId), tunnel) ?? nextId}
          </span>{' '}
          becomes the latest for {formatList([...services].sort())}, because it
          has the highest revision
        </li>
      ))}
      {leftEmpty.length > 0 && (
        <li>
          {formatList(leftEmpty)} {leftEmpty.length === 1 ? 'has' : 'have'} no
          other deployment and will be removed
        </li>
      )}
    </>
  );
}
