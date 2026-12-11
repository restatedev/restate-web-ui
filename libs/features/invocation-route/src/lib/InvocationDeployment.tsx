import type { Invocation } from '@restate/data-access-admin-api-spec';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import {
  Deployment,
  DeploymentTagBadge,
  SDK,
} from '@restate/features-deployment';
import { GithubMetadata, hasGithubMetadata } from '@restate/features-options';
import { Badge } from '@restate/ui-badge';
import { CardRow } from '@restate/ui-card';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

const styles = tv({
  base: 'flex flex-col items-start text-xs',
});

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

function MissingDeployment({
  deploymentId,
  variant,
}: {
  deploymentId: string;
  variant: 'section' | 'card';
}) {
  if (variant === 'card') {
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
            <div className="text-2xs text-subtle">
              It may have been removed.
            </div>
          </div>
        </div>
        <span className="min-w-2 flex-auto" />
        <DeploymentId deploymentId={deploymentId} />
      </CardRow>
    );
  }

  return (
    <div className="flex h-9 w-full min-w-0 items-center px-1.5 py-1">
      <span className="flex-auto shrink-0 pl-1 text-0.5xs font-medium text-muted">
        Deployment not found
      </span>
      <DeploymentId deploymentId={deploymentId} />
    </div>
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

export function InvocationDeployment({
  invocation,
  className,
  showSdk = false,
  showGithub = false,
  variant = 'section',
}: {
  invocation: Invocation;
  className?: string;
  showSdk?: boolean;
  showGithub?: boolean;
  variant?: 'section' | 'card';
}) {
  const { data } = useListDeployments();
  const deploymentId =
    invocation.last_attempt_deployment_id ?? invocation.pinned_deployment_id;
  if (deploymentId) {
    const deployment = data?.deployments.get(deploymentId);
    const revision = deployment?.services.find(
      ({ name }) => name === invocation.target_service_name,
    )?.revision;

    if (revision && variant === 'card') {
      return (
        <>
          <CardRow variant="hero" className="items-stretch">
            <Deployment
              deploymentId={deploymentId}
              revision={revision}
              className="m-0 w-full max-w-full p-0 pr-0.5 font-normal text-inherit [&_a:before]:rounded-md"
            />
          </CardRow>
          {showSdk &&
            (invocation.last_attempt_server || deployment.sdk_version) && (
              <CardRow>
                <SDK
                  lastAttemptServer={
                    invocation.last_attempt_server ??
                    deployment.sdk_version ??
                    undefined
                  }
                  className="-mt-0.5 max-w-[calc(100%-1.75rem)] gap-2 text-xs font-medium text-tertiary"
                />
              </CardRow>
            )}
          {hasGithubMetadata(deployment.metadata) && showGithub && (
            <CardRow>
              <GithubMetadata
                metadata={deployment.metadata}
                className="w-full pl-0.5"
              />
            </CardRow>
          )}
        </>
      );
    }

    if (!revision && variant === 'card') {
      return <MissingDeployment deploymentId={deploymentId} variant="card" />;
    }

    return revision ? (
      <div className={styles({ className })}>
        <div className="flex h-9 w-full items-center px-1.5 py-1 not-last:border-b">
          <Deployment
            deploymentId={deploymentId}
            revision={revision}
            className="m-0 w-full max-w-full p-0 pr-0.5 font-normal text-inherit [&_a:before]:rounded-md"
          />
        </div>
        {invocation.deployment_tag && (
          <InvocationDeploymentTagRow tag={invocation.deployment_tag} />
        )}
        {showSdk &&
          (invocation.last_attempt_server || deployment.sdk_version) && (
            <div className="flex h-9 w-full items-center px-1.5 py-1 not-last:border-b">
              <SDK
                lastAttemptServer={
                  invocation.last_attempt_server ??
                  deployment.sdk_version ??
                  undefined
                }
                className="-mt-0.5 max-w-[calc(100%-1.75rem)] gap-2 text-xs font-medium text-tertiary"
              />
            </div>
          )}
        {hasGithubMetadata(deployment.metadata) && showGithub && (
          <div className="flex h-9 w-full items-center px-1.5 py-1 not-last:border-b">
            <GithubMetadata
              metadata={deployment.metadata}
              className="w-full pl-0.5"
            />
          </div>
        )}
      </div>
    ) : (
      <MissingDeployment deploymentId={deploymentId} variant="section" />
    );
  }
  if (invocation.deployment_tag && variant === 'section') {
    return (
      <div className={styles({ className })}>
        <InvocationDeploymentTagRow tag={invocation.deployment_tag} />
      </div>
    );
  }
  return null;
}

function InvocationDeploymentTagRow({ tag }: { tag: string }) {
  return (
    <div className="flex h-9 w-full items-center gap-2 px-1.5 py-1 not-last:border-b">
      <span className="pl-1 text-0.5xs font-medium text-muted">
        Deployment tag
      </span>
      <DeploymentTagBadge tag={tag} />
    </div>
  );
}
