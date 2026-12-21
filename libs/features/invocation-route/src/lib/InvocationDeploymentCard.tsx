import type { Invocation } from '@restate/data-access-admin-api-spec';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import {
  CopyableVersionId,
  getSDKVersion,
  resolveDeploymentEndpoint,
  sdkDisplayName,
  sdkIconName,
  useDeploymentLabel,
} from '@restate/features-deployment';
import {
  hasGithubMetadata,
  MiniGithubMetadata,
} from '@restate/features-options';
import { useRestateContext } from '@restate/features-restate-context';
import { Badge } from '@restate/ui-badge';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { IconName } from '@restate/ui-icons';
import {
  InlineTooltip,
  TruncateMiddle,
  TruncateWithTooltip,
} from '@restate/ui-tooltip';
import { deploymentHref } from '@restate/util-panel';
import {
  CopyValue,
  DetailLabel,
  detailLinkValueStyles,
} from './InvocationDetailsCard';
import { MissingDeployment } from './InvocationDeployment';
import { AffinityDeploymentLink } from './AffinityDeploymentLink';
import { getInvocationAffinity, type InvocationAffinity } from './affinity';

const AFFINITY_LABELS: Record<InvocationAffinity['policy'], string> = {
  required: 'Required',
  preferred: 'Preferred',
};

function affinityHint({ policy, source }: InvocationAffinity, name: string) {
  if (source === 'header') {
    return `Sent with the version header, so it runs only on ${name}.`;
  }
  if (source === 'caller') {
    return policy === 'required'
      ? `Its caller runs on ${name} and requires its calls to run there too.`
      : `Its caller runs on ${name}, so it runs there when ${name} serves the handler, otherwise on the latest.`;
  }
  return policy === 'required'
    ? `It runs only on ${name}.`
    : `It runs on ${name} when ${name} serves the handler, otherwise on the latest.`;
}

function AffinityRow({
  affinity,
  deploymentId,
}: {
  affinity: InvocationAffinity;
  deploymentId: string;
}) {
  const name =
    useDeploymentLabel(affinity.deploymentId).name ?? affinity.deploymentId;
  return (
    <CardRow
      label={
        <DetailLabel icon={IconName.Affinity}>
          <InlineTooltip description={affinityHint(affinity, name)}>
            Affinity
          </InlineTooltip>
        </DetailLabel>
      }
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {affinity.deploymentId !== deploymentId && (
          <span className="min-w-0 truncate text-xs">
            <AffinityDeploymentLink deploymentId={affinity.deploymentId} />
          </span>
        )}
        <Badge size="sm">{AFFINITY_LABELS[affinity.policy]}</Badge>
      </span>
    </CardRow>
  );
}

export function InvocationDeploymentCard({
  invocation,
}: {
  invocation?: Invocation;
}) {
  const { data } = useListDeployments();
  const { tunnel, baseUrl } = useRestateContext();
  const affinity = getInvocationAffinity(invocation);
  const deploymentId =
    invocation?.last_attempt_deployment_id ??
    invocation?.pinned_deployment_id ??
    affinity?.deploymentId;
  const deployment = deploymentId
    ? data?.deployments.get(deploymentId)
    : undefined;
  const { endpoint, label, icon, tunnelName } = resolveDeploymentEndpoint(
    deployment,
    tunnel,
  );

  if (!invocation || !deploymentId) return null;

  const revision = deployment?.services.find(
    ({ name }) => name === invocation.target_service_name,
  )?.revision;
  const { sdk, version } = getSDKVersion(
    invocation.last_attempt_server ?? deployment?.sdk_version ?? undefined,
  );
  const address = endpoint ?? deploymentId;
  const linkName = tunnelName ? `@${tunnelName} ${address}` : address;
  const sdkIcon = sdkIconName(sdk);

  return (
    <Card intent="none">
      <CardHeader title="Deployment" icon={IconName.Blocks}>
        <span className="truncate text-2xs font-medium text-subtle">
          {invocation.last_attempt_deployment_id
            ? 'Last attempt'
            : invocation.pinned_deployment_id
              ? 'Pinned'
              : 'Affinity'}
        </span>
      </CardHeader>
      {data && !deployment ? (
        <MissingDeployment deploymentId={deploymentId} />
      ) : (
        <>
          <CardLinkRow
            href={deploymentHref(baseUrl, { deployment: deploymentId })}
            aria-label={`Open deployment ${linkName}`}
            variant="hero"
          >
            <span className={detailLinkValueStyles({ hero: true })}>
              <DetailLabel icon={icon} tile>
                <TruncateWithTooltip
                  copyText={address}
                  tooltipContent={linkName}
                  hideCopy
                >
                  <TruncateMiddle
                    text={label ?? deploymentId}
                    start={4}
                    end={6}
                    monospace={false}
                  />
                </TruncateWithTooltip>
              </DetailLabel>
            </span>
          </CardLinkRow>
          {tunnelName && (
            <CardRow
              label={<DetailLabel icon={IconName.AtSign}>Tunnel</DetailLabel>}
            >
              <CopyValue value={tunnelName} />
            </CardRow>
          )}
          {deployment?.version_id && (
            <CardRow
              label={
                <DetailLabel icon={IconName.Bookmark}>Version ID</DetailLabel>
              }
            >
              <CopyableVersionId value={deployment.version_id} />
            </CardRow>
          )}
          {affinity && (
            <AffinityRow affinity={affinity} deploymentId={deploymentId} />
          )}
          {revision !== undefined && (
            <CardRow
              label={<DetailLabel icon={IconName.Box}>Revision</DetailLabel>}
            >
              <Badge size="sm" mono>
                {revision}
              </Badge>
            </CardRow>
          )}
          {sdk && (
            <CardRow
              label={
                <DetailLabel icon={sdkIcon ?? IconName.Code}>
                  {`${sdkDisplayName(sdk)} SDK`}
                </DetailLabel>
              }
            >
              {version && <CopyValue value={version} />}
            </CardRow>
          )}
          {deployment && hasGithubMetadata(deployment.metadata) && (
            <CardRow
              label={<DetailLabel icon={IconName.Github}>GitHub</DetailLabel>}
            >
              <MiniGithubMetadata metadata={deployment.metadata} />
            </CardRow>
          )}
        </>
      )}
    </Card>
  );
}
