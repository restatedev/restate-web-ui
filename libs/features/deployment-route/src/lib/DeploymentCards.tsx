import type { DetailedDeployment } from '@restate/data-access-admin-api-spec';
import {
  isHttpDeployment,
  isLambdaDeployment,
} from '@restate/data-access-admin-api-spec';
import {
  GithubMetadata,
  getCustomMetadataEntries,
  hasGithubMetadata,
} from '@restate/features-options';
import {
  DeploymentProtocolRows,
  DeploymentSdkRow,
  RegisteredCaption,
  useIsDeprecatedDeployment,
} from '@restate/features-service-route';
import { Badge } from '@restate/ui-badge';
import {
  DefaultRouteBadge,
  DeploymentTagBadge,
  drainDeploymentHref,
  promoteDeploymentHref,
  tagDeploymentHref,
  untagDeploymentHref,
  useDeploymentRoutes,
} from '@restate/features-deployment';
import { useRestateContext } from '@restate/features-restate-context';
import { Link } from '@restate/ui-link';
import { Card, CardHeader, CardRow } from '@restate/ui-card';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import { formatNumber, formatPlurals } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import type { ReactNode } from 'react';
import { Skeleton } from '@restate/ui-loading';

const valueStyles = tv({
  base: 'text-xs text-tertiary tabular-nums',
});

const captionStyles = tv({
  base: 'flex min-w-0 items-center gap-1 text-2xs font-medium text-subtle',
  variants: {
    tone: {
      default: '',
      warning: 'text-warning-strong',
    },
  },
  defaultVariants: { tone: 'default' },
});

function CopyValue({ value }: { value: string }) {
  return (
    <Badge size="sm" mono className="ml-1 min-w-0 py-0 pr-0 align-middle">
      <span className="truncate">{value}</span>
      <Copy copyText={value} size="2xs" className="ml-1" />
    </Badge>
  );
}

function MonoLabel({ children }: { children: ReactNode }) {
  return <span className="font-mono">{children}</span>;
}

function ServerInfoRows({ info }: { info?: DetailedDeployment['info'] }) {
  if (!info || info.length === 0) {
    return null;
  }
  return (
    <>
      {info.map((item, index) => (
        <CardRow key={`${item.code ?? ''}-${index}`} className="py-2">
          <span
            className={captionStyles({
              tone: 'warning',
              className: 'items-start',
            })}
          >
            <Icon name={IconName.TriangleAlert} size="xs" className="mt-px" />
            <span className="min-w-0 font-normal">
              {item.code && <MonoLabel>{item.code}: </MonoLabel>}
              {item.message}
            </span>
          </span>
        </CardRow>
      ))}
    </>
  );
}

export function DetailsCard({
  deployment,
  registeredAt,
}: {
  deployment?: DetailedDeployment;
  registeredAt?: string;
}) {
  const isDeprecated = useIsDeprecatedDeployment(deployment);

  return (
    <Card intent={isDeprecated ? 'warning' : 'none'}>
      <CardHeader title="Details" icon={IconName.Info}>
        <RegisteredCaption date={registeredAt} />
      </CardHeader>
      {deployment ? (
        <DeploymentSdkRow deployment={deployment} />
      ) : (
        <CardRow>
          <Skeleton shape="pill" className="h-4 w-32" />
        </CardRow>
      )}
      <DeploymentProtocolRows deployment={deployment} />
      {deployment && isLambdaDeployment(deployment) && (
        <>
          {deployment.assume_role_arn && (
            <CardRow label="Assume role">
              <CopyValue value={deployment.assume_role_arn} />
            </CardRow>
          )}
          {deployment.compression && (
            <CardRow label="Compression">
              <span className={valueStyles()}>{deployment.compression}</span>
            </CardRow>
          )}
        </>
      )}
      <ServerInfoRows info={deployment?.info} />
    </Card>
  );
}

const routingStyles = tv({
  slots: {
    tags: 'flex min-w-0 flex-wrap items-center justify-end gap-1',
    tag: 'flex items-center',
    actions: 'flex flex-wrap items-center gap-1.5',
  },
});

export function getDefaultRoutingCoverage(
  defaultServicesCount: number,
  servicesCount: number,
) {
  if (defaultServicesCount === 0) return 'Not serving default';
  if (defaultServicesCount >= servicesCount) {
    return `Serving default for all ${formatNumber(servicesCount)} ${formatPlurals(
      servicesCount,
      { one: 'service', other: 'services' },
    )}`;
  }
  return `Serving default for ${formatNumber(defaultServicesCount)} of ${formatNumber(servicesCount)} services`;
}

export function RoutingCard({
  deploymentId,
  servicesCount,
}: {
  deploymentId: string;
  servicesCount: number;
}) {
  const { supportsDeploymentTags } = useRestateContext();
  const { tags, defaultServices, isRouted, isLoaded } =
    useDeploymentRoutes(deploymentId);
  const styles = routingStyles();
  const servesDefaultForAll =
    servicesCount > 0 && defaultServices.length >= servicesCount;

  return (
    <Card intent="none">
      <CardHeader title="Routing" icon={IconName.Tag} />
      <CardRow label="Default">
        {isLoaded ? (
          <span className="flex min-w-0 items-center gap-1.5">
            {defaultServices.length > 0 && <DefaultRouteBadge />}
            <span className={valueStyles()}>
              {getDefaultRoutingCoverage(defaultServices.length, servicesCount)}
            </span>
          </span>
        ) : (
          <Skeleton shape="pill" className="h-4 w-32" />
        )}
      </CardRow>
      <CardRow label="Tags">
        <span className={styles.tags()}>
          {tags.length === 0 && (
            <span className={valueStyles()}>No deployment tags</span>
          )}
          {tags.map((tag) => (
            <span key={tag} className={styles.tag()}>
              <DeploymentTagBadge tag={tag} />
              {supportsDeploymentTags && (
                <Link
                  variant="icon"
                  href={untagDeploymentHref(deploymentId, tag)}
                  aria-label={`Remove deployment tag ${tag}`}
                >
                  <Icon name={IconName.X} size="2xs" tone="muted" />
                </Link>
              )}
            </span>
          ))}
        </span>
      </CardRow>
      {supportsDeploymentTags && (
        <CardRow>
          <span className={styles.actions()}>
            <Link
              variant="secondary-button"
              size="xs"
              href={tagDeploymentHref(deploymentId)}
            >
              <Icon name={IconName.Plus} size="xs" tone="dimmed" />
              Add tag
            </Link>
            {!servesDefaultForAll && (
              <Link
                variant="secondary-button"
                size="xs"
                href={promoteDeploymentHref(deploymentId)}
              >
                <Icon name={IconName.ArrowUp} size="xs" tone="dimmed" />
                Promote
              </Link>
            )}
            {isRouted && (
              <Link
                variant="secondary-button"
                size="xs"
                href={drainDeploymentHref(deploymentId)}
              >
                <Icon name={IconName.CircleStop} size="xs" tone="dimmed" />
                Drain
              </Link>
            )}
          </span>
        </CardRow>
      )}
    </Card>
  );
}

export function hasHeadersCardContent(deployment?: DetailedDeployment) {
  if (!deployment) {
    return false;
  }
  return (
    Object.keys(deployment.additional_headers ?? {}).length > 0 ||
    Boolean(isHttpDeployment(deployment) && deployment.auth?.GoogleIdToken)
  );
}

export function HeadersCard({
  deployment,
}: {
  deployment: DetailedDeployment;
}) {
  const headers = Object.entries(deployment.additional_headers ?? {});
  const auth = isHttpDeployment(deployment)
    ? deployment.auth?.GoogleIdToken
    : undefined;

  return (
    <Card intent="none">
      <CardHeader title="Headers" icon={IconName.TableProperties}>
        {headers.length > 0 && (
          <span className={captionStyles()}>
            {formatNumber(headers.length)}{' '}
            {formatPlurals(headers.length, { one: 'header', other: 'headers' })}
          </span>
        )}
      </CardHeader>
      {headers.map(([name, value]) => (
        <CardRow key={name} label={<MonoLabel>{name}</MonoLabel>}>
          <CopyValue value={value} />
        </CardRow>
      ))}
      {auth && (
        <>
          <CardRow label="Authentication">
            <span className={valueStyles()}>Google ID token</span>
          </CardRow>
          {auth.audience && (
            <CardRow label="Audience">
              <CopyValue value={auth.audience} />
            </CardRow>
          )}
          {auth.impersonate_service_account && (
            <CardRow label="Impersonate">
              <CopyValue value={auth.impersonate_service_account} />
            </CardRow>
          )}
        </>
      )}
    </Card>
  );
}

export function hasMetadataCardContent(deployment?: DetailedDeployment) {
  return Boolean(
    deployment &&
    (hasGithubMetadata(deployment.metadata) ||
      getCustomMetadataEntries(deployment.metadata).length > 0),
  );
}

export function MetadataCard({
  deployment,
}: {
  deployment: DetailedDeployment;
}) {
  const entries = getCustomMetadataEntries(deployment.metadata);
  return (
    <Card intent="none">
      <CardHeader title="Metadata" icon={IconName.Info} />
      {hasGithubMetadata(deployment.metadata) && (
        <CardRow>
          <GithubMetadata
            metadata={deployment.metadata}
            className="w-full pl-0.5"
          />
        </CardRow>
      )}
      {entries.map(([name, value]) => (
        <CardRow key={name} label={<MonoLabel>{name}</MonoLabel>}>
          <CopyValue value={value} />
        </CardRow>
      ))}
    </Card>
  );
}
