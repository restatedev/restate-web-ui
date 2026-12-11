import type { Invocation } from '@restate/data-access-admin-api-spec';
import { Card, CardHeader, CardRow } from '@restate/ui-card';
import { DeploymentTagBadge } from '@restate/features-deployment';
import { IconName } from '@restate/ui-icons';
import { InvocationDeployment } from './InvocationDeployment';

export function InvocationDeploymentCard({
  invocation,
}: {
  invocation?: Invocation;
}) {
  const deploymentId =
    invocation?.last_attempt_deployment_id ?? invocation?.pinned_deployment_id;

  if (!invocation || (!deploymentId && !invocation.deployment_tag)) {
    return null;
  }

  return (
    <Card intent="none">
      <CardHeader title="Deployment" icon={IconName.Http}>
        {invocation.last_attempt_deployment_id && (
          <span className="text-2xs font-medium text-subtle">Last attempt</span>
        )}
      </CardHeader>
      <InvocationDeployment
        invocation={invocation}
        variant="card"
        showSdk
        showGithub
      />
      {invocation.deployment_tag && (
        <CardRow label="Deployment tag">
          <DeploymentTagBadge tag={invocation.deployment_tag} />
        </CardRow>
      )}
    </Card>
  );
}
