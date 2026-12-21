import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import { HoverTooltip, TruncateWithTooltip } from '@restate/ui-tooltip';
import {
  DeploymentId,
  Revision as ServiceRevision,
} from '@restate/data-access-admin-api-spec';
import { resolveDeploymentEndpoint } from './deploymentLabel';
import { Revision } from './Revision';
import { deploymentHref } from '@restate/util-panel';
import { Link } from '@restate/ui-link';
import { useRef } from 'react';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import { Badge } from '@restate/ui-badge';
import { Copy } from '@restate/ui-copy';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { Button } from '@restate/ui-button';
import { MiniGithubMetadata } from '@restate/features-options';
import { MiniSDK } from './SDK';

const styles = tv({
  base: 'group/deployment relative flex flex-row items-center border border-transparent text-0.5xs transition-all ease-in-out',
  variants: {
    variant: {
      secondary: '-m-1 gap-0.5 p-1',
      primary:
        '-mx-1 my-0 min-h-[2.625rem] gap-2 rounded-lg px-1 py-0.5 text-base',
    },
  },
  defaultVariants: {
    variant: 'secondary',
  },
});

const copyButtonStyles = tv({
  base: 'relative z-[2] h-5.5 w-5.5 shrink-0 rounded-md p-1 opacity-0 transition-opacity duration-150 group-focus-within/deployment:opacity-100 group-hover/deployment:opacity-100 focus-visible:opacity-100',
});

const iconContainerStyles = tv({
  base: 'shrink-0 border bg-surface shadow-xs',
  variants: {
    variant: {
      secondary: 'mr-1.5 h-6 w-6 rounded-md',
      primary: 'h-7 w-7 rounded-lg',
    },
  },
  defaultVariants: {
    variant: 'secondary',
  },
});

const iconStyles = tv({
  base: 'h-full w-full p-1',
  variants: {
    variant: {
      secondary: 'text-subtle',
      primary: 'fill-accent-muted text-accent-subtle drop-shadow-md',
    },
  },
  defaultVariants: {
    variant: 'secondary',
  },
});

const bodyStyles = tv({
  base: 'min-w-[6ch] flex-auto text-tertiary',
  variants: {
    variant: {
      secondary: 'mr-2',
      primary: 'mr-0',
    },
  },
  defaultVariants: {
    variant: 'secondary',
  },
});

const nameChipStyles = tv({
  base: 'relative z-[2] shrink-0 translate-y-px rounded-sm py-0.5 text-[0.9em] leading-3 text-current',
  variants: {
    kind: {
      tunnel: 'max-w-fit cursor-default',
      version: 'max-w-[24ch]',
    },
  },
});

const endpointStyles = tv({
  base: 'min-w-0 flex-auto basis-full',
  variants: {
    variant: {
      secondary: '',
      primary: 'text-base font-medium text-secondary',
    },
    hasVersionChip: {
      true: 'flex-initial basis-auto',
      false: '',
    },
  },
  defaultVariants: {
    variant: 'secondary',
    hasVersionChip: false,
  },
});

export const MIN_SUPPORTED_SERVICE_PROTOCOL_VERSION = 5;

export function Deployment({
  className,
  revision,
  deploymentId,
  showEndpoint = true,
  showEndpointCopyButton = false,
  showLink = true,
  showGithubMetadata = false,
  showSdk = false,
  variant = 'secondary',
}: {
  revision?: ServiceRevision;
  className?: string;
  deploymentId?: DeploymentId;
  showEndpoint?: boolean;
  showEndpointCopyButton?: boolean;
  showLink?: boolean;
  showGithubMetadata?: boolean;
  showSdk?: boolean;
  variant?: 'primary' | 'secondary';
}) {
  const { tunnel, baseUrl } = useRestateContext();
  const { data: { deployments } = {} } = useListDeployments({
    refetchOnMount: false,
  });
  const deployment = deploymentId ? deployments?.get(deploymentId) : undefined;
  const linkRef = useRef<HTMLAnchorElement>(null);
  const versionId = deployment?.version_id ?? undefined;

  const isDeprecated = Boolean(
    deployment &&
    deployment.max_protocol_version < MIN_SUPPORTED_SERVICE_PROTOCOL_VERSION,
  );

  if (!deployment) {
    if (deploymentId) {
      return (
        <div className={styles({ className, variant })}>
          <div className={bodyStyles({ variant })}>
            <div className={endpointStyles({ variant })}>
              <TruncateWithTooltip
                copyText={deploymentId}
                triggerRef={linkRef}
                className="[&_.badge]:bg-inverse-muted"
              >
                {deploymentId}
              </TruncateWithTooltip>
            </div>
          </div>
          {showLink && (
            <Link
              ref={linkRef}
              aria-label={deploymentId}
              variant="secondary"
              href={deploymentHref(baseUrl, { deployment: deploymentId })}
              className="m-1 ml-0 rounded-full outline-offset-0 before:absolute before:inset-0 before:rounded-lg before:content-[''] hover:before:bg-tint-subtle pressed:before:bg-tint"
            >
              <Icon name={IconName.ChevronRight} size="md" tone="subtle" />
            </Link>
          )}
        </div>
      );
    }
    return null;
  }

  const {
    endpoint: deploymentEndpoint,
    isTunnel,
    tunnelName,
    icon,
  } = resolveDeploymentEndpoint(deployment, tunnel);

  return (
    <div
      className={styles({ className, variant })}
      data-deprecated={isDeprecated}
    >
      {isDeprecated ? (
        <Popover>
          <PopoverTrigger>
            <Button
              className="z-[2] mr-1.5 rounded-md border-warning bg-warning-subtle p-1"
              variant="secondary"
            >
              <Icon
                name={IconName.TriangleAlert}
                size="sm"
                className="text-warning-subtle"
              />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="max-w-md">
            <div className="p-4 text-0.5xs text-warning">
              <span className="font-semibold">Unsupported SDK Version:</span>{' '}
              This deployment uses an obsolete SDK version (Service Protocol{' '}
              {deployment.max_protocol_version}) that is no longer supported.
              Please upgrade…
            </div>
          </PopoverContent>
        </Popover>
      ) : (
        <div className={iconContainerStyles({ variant })}>
          <Icon name={icon} className={iconStyles({ variant })} />
        </div>
      )}

      <div className={bodyStyles({ variant })}>
        <div className="flex max-w-full min-w-0 items-center gap-1.5">
          {isTunnel && (
            <HoverTooltip
              content={
                <p className="flex items-center">
                  Tunnel name:{' '}
                  <code className="ml-1 inline-block">{tunnelName}</code>
                  <Copy
                    copyText={String(tunnelName)}
                    className="ml-4 h-5 w-5 rounded-xs bg-inverse/90 p-1 hover:bg-inverse-emphasis pressed:bg-inverse-strong"
                  />
                </p>
              }
            >
              <Badge
                size="xs"
                mono
                className={nameChipStyles({ kind: 'tunnel' })}
              >
                <Icon name={IconName.AtSign} size="xs" className="mr-0.5" />
                <div className="max-w-[20ch] truncate">{tunnelName}</div>
              </Badge>
            </HoverTooltip>
          )}
          <div
            className={endpointStyles({
              variant,
              hasVersionChip: Boolean(versionId),
            })}
          >
            <TruncateWithTooltip
              copyText={deploymentEndpoint}
              triggerRef={linkRef}
              hideCopy={showEndpointCopyButton}
              className="[&_.badge]:bg-inverse-muted"
            >
              {showEndpoint ? deploymentEndpoint : deploymentId}
            </TruncateWithTooltip>
          </div>
          {versionId && (
            <Badge
              size="xs"
              mono
              className={nameChipStyles({ kind: 'version' })}
            >
              <TruncateWithTooltip
                copyText={versionId}
                containerClassName="min-w-0"
              >
                {versionId}
              </TruncateWithTooltip>
            </Badge>
          )}
          {showEndpointCopyButton && deploymentEndpoint && (
            <Copy
              copyText={deploymentEndpoint}
              className={copyButtonStyles()}
            />
          )}
        </div>
      </div>

      {showSdk && (
        <MiniSDK
          sdkVersion={deployment.sdk_version}
          className="z-[2] text-muted"
        />
      )}
      {showGithubMetadata && (
        <MiniGithubMetadata metadata={deployment.metadata} className="z-[2]" />
      )}
      {revision && <Revision revision={revision} className="z-2 ml-auto" />}
      {showLink && (
        <Link
          ref={linkRef}
          aria-label={deploymentEndpoint}
          variant="secondary"
          href={deploymentHref(baseUrl, { deployment: deployment.id })}
          className="m-1 ml-0 rounded-full outline-offset-0 before:absolute before:inset-0 before:rounded-lg before:content-[''] hover:before:bg-tint-subtle pressed:before:bg-tint"
        >
          <Icon name={IconName.ChevronRight} size="md" tone="subtle" />
        </Link>
      )}
    </div>
  );
}
