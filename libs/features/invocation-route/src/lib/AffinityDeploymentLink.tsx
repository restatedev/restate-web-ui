import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { resolveDeploymentEndpoint } from '@restate/features-deployment';
import { useRestateContext } from '@restate/features-restate-context';
import { Link } from '@restate/ui-link';
import { deploymentHref } from '@restate/util-panel';

export function useDeploymentShortName(deploymentId: string) {
  const { data } = useListDeployments();
  const { tunnel } = useRestateContext();
  const deployment = data?.deployments.get(deploymentId);
  const { label } = resolveDeploymentEndpoint(deployment, tunnel);
  return deployment?.version_id ?? label ?? deploymentId;
}

export function AffinityDeploymentLink({
  deploymentId,
  intent,
}: {
  deploymentId: string;
  intent?: 'danger';
}) {
  const { baseUrl } = useRestateContext();
  const name = useDeploymentShortName(deploymentId);
  return (
    <Link
      href={deploymentHref(baseUrl, { deployment: deploymentId })}
      variant="secondary"
      intent={intent}
    >
      {name}
    </Link>
  );
}
