import type { Invocation } from '@restate/data-access-admin-api-spec';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import {
  getSDKVersion,
  resolveDeploymentEndpoint,
  sdkDisplayName,
  sdkIconName,
} from '@restate/features-deployment';
import {
  hasGithubMetadata,
  MiniGithubMetadata,
} from '@restate/features-options';
import { useRestateContext } from '@restate/features-restate-context';
import { Badge } from '@restate/ui-badge';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { IconName } from '@restate/ui-icons';
import { TruncateMiddle, TruncateWithTooltip } from '@restate/ui-tooltip';
import { deploymentHref } from '@restate/util-panel';
import {
  CopyValue,
  DetailLabel,
  detailLinkValueStyles,
} from './InvocationDetailsCard';
import { MissingDeployment } from './InvocationDeployment';

export function InvocationDeploymentCard({
  invocation,
}: {
  invocation?: Invocation;
}) {
  const { data } = useListDeployments();
  const { tunnel, baseUrl } = useRestateContext();
  const deploymentId =
    invocation?.last_attempt_deployment_id ?? invocation?.pinned_deployment_id;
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
          {invocation.last_attempt_deployment_id ? 'Last attempt' : 'Pinned'}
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
                {tunnelName && endpoint && (
                  <span className="shrink-0 whitespace-nowrap">
                    <Badge size="xs" mono>
                      <span className="max-w-[20ch] truncate">
                        @{tunnelName}
                      </span>
                    </Badge>
                  </span>
                )}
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
