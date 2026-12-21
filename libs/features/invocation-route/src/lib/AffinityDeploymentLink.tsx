import { useDeploymentLabel, VersionId } from '@restate/features-deployment';
import { useRestateContext } from '@restate/features-restate-context';
import { Link } from '@restate/ui-link';
import { deploymentHref } from '@restate/util-panel';

export function AffinityDeploymentLink({
  deploymentId,
  intent,
}: {
  deploymentId: string;
  intent?: 'danger';
}) {
  const { baseUrl } = useRestateContext();
  const { name, versionId } = useDeploymentLabel(deploymentId);
  return (
    <Link
      href={deploymentHref(baseUrl, { deployment: deploymentId })}
      variant="secondary"
      intent={intent}
    >
      {versionId ? (
        <span className="inline-block max-w-full align-middle font-mono">
          <VersionId value={versionId} hideCopy />
        </span>
      ) : (
        (name ?? deploymentId)
      )}
    </Link>
  );
}
