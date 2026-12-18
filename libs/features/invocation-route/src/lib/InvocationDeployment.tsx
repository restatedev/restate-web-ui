import type { Invocation } from '@restate/data-access-admin-api-spec';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { Deployment } from '@restate/features-deployment';
import { Badge } from '@restate/ui-badge';
import { CardRow } from '@restate/ui-card';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import { TruncateWithTooltip } from '@restate/ui-tooltip';

function DeploymentId({ deploymentId }: { deploymentId: string }) {
  return (
    <Badge
      size="sm"
      mono
      className="ml-1 max-w-48 min-w-0 py-0 pr-0 align-middle"
    >
      <TruncateWithTooltip
        tooltipContent={deploymentId}
        copyText={deploymentId}
        hideCopy
      >
        <span className="block truncate">{deploymentId}</span>
      </TruncateWithTooltip>
      <Copy copyText={deploymentId} size="2xs" className="ml-1" />
    </Badge>
  );
}

export function MissingDeployment({ deploymentId }: { deploymentId: string }) {
  return (
    <CardRow variant="hero" className="flex-wrap gap-y-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-pending-subtle text-pending">
          <Icon name={IconName.TriangleAlert} size="sm" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-medium text-tertiary">
            Deployment not found
          </div>
          <div className="text-2xs text-subtle">It may have been removed.</div>
        </div>
      </div>
      <span className="min-w-2 flex-auto" />
      <DeploymentId deploymentId={deploymentId} />
    </CardRow>
  );
}

export function InvocationDeploymentCell({
  invocation,
  className,
}: {
  invocation: Invocation;
  className?: string;
}) {
  const { data } = useListDeployments();
  const deploymentId =
    invocation.last_attempt_deployment_id ?? invocation.pinned_deployment_id;
  if (deploymentId) {
    const deployment = data?.deployments.get(deploymentId);
    const revision = deployment?.services.find(
      ({ name }) => name === invocation.target_service_name,
    )?.revision;
    return (
      <Deployment
        deploymentId={deploymentId}
        revision={revision}
        className={[
          'm-0 w-full max-w-full p-0 pr-0.5 font-normal text-inherit [&_a:before]:rounded-md',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      />
    );
  }

  return null;
}
