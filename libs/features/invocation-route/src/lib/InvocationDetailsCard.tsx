import { useListSubscriptions } from '@restate/data-access-admin-api-hooks';
import type {
  Invocation,
  VqueueSnapshot,
} from '@restate/data-access-admin-api-spec';
import { InvocationId } from '@restate/features-invocation-ui';
import { useRestateContext } from '@restate/features-restate-context';
import {
  getServiceTargetEntityLink,
  ServiceTarget,
} from '@restate/features-service-target';
import { LimitKey, VQueueIdDisplay } from '@restate/features-vqueue-ui';
import { Badge } from '@restate/ui-badge';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { Copy } from '@restate/ui-copy';
import { Icon, IconName } from '@restate/ui-icons';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import type { ReactNode } from 'react';

export const detailLinkValueStyles = tv({
  base: 'inline-flex max-w-full min-w-0 items-center rounded-lg pr-1 transition-colors group-hover:bg-tint-subtle',
  variants: {
    alignEnd: { true: '-mr-1', false: '' },
    hero: { true: 'text-0.5xs text-tertiary', false: '' },
  },
  defaultVariants: { alignEnd: false, hero: false },
});

export function CopyValue({ value }: { value: string }) {
  return (
    <Badge size="sm" mono className="ml-1 min-w-0 py-0 pr-0 align-middle">
      <TruncateWithTooltip hideCopy>{value}</TruncateWithTooltip>
      <Copy copyText={value} size="2xs" className="ml-1" />
    </Badge>
  );
}

const detailIconStyles = tv({
  slots: {
    box: 'flex h-6 w-6 shrink-0 items-center justify-center',
    icon: 'h-3.5 w-3.5',
  },
  variants: {
    tile: {
      true: {
        box: 'rounded-md border bg-surface shadow-xs',
        icon: 'text-subtle',
      },
      false: {},
    },
  },
  defaultVariants: { tile: false },
});

export function DetailLabel({
  icon,
  iconClassName,
  tile = false,
  children,
}: {
  icon: IconName;
  iconClassName?: string;
  tile?: boolean;
  children: ReactNode;
}) {
  const styles = detailIconStyles({ tile });
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className={styles.box()}>
        <Icon
          name={icon}
          className={styles.icon({ className: iconClassName })}
        />
      </span>
      {children}
    </span>
  );
}

function RelatedEntityRow({
  label,
  icon,
  href,
  ariaLabel,
  children,
}: {
  label: string;
  icon: IconName;
  href: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  return (
    <CardLinkRow
      href={href}
      aria-label={ariaLabel}
      label={<DetailLabel icon={icon}>{label}</DetailLabel>}
      variant="hero"
      showChevron={false}
    >
      {children}
    </CardLinkRow>
  );
}

function SubscriptionRow({ subscriptionId }: { subscriptionId: string }) {
  const { data } = useListSubscriptions({ refetchOnMount: false });
  const source =
    data?.subscriptions?.find(({ id }) => id === subscriptionId)?.source ??
    subscriptionId;

  return (
    <CardRow
      label={<DetailLabel icon={IconName.Radio}>Subscription</DetailLabel>}
    >
      <CopyValue value={source} />
    </CardRow>
  );
}

export function InvocationDetailsCard({
  invocation,
  vqueueSnapshot,
}: {
  invocation?: Invocation;
  vqueueSnapshot?: VqueueSnapshot;
}) {
  const { baseUrl } = useRestateContext();
  if (!invocation) return null;

  const idempotencyId = invocation.idempotency_key;
  const traceId = invocation.trace_id;
  const createdRestateVersion = invocation.created_using_restate_version;
  const restateVersion =
    createdRestateVersion && !createdRestateVersion.startsWith('0.0.0')
      ? createdRestateVersion
      : undefined;
  const scope = invocation.scope;
  const vqueueId = vqueueSnapshot?.identity.vqueueId ?? invocation.vqueue_id;
  const limitKey = vqueueSnapshot?.identity.limitKey ?? invocation.limit_key;
  const service = invocation.target_service_name;
  const serviceKey = invocation.target_service_key;
  const handler = invocation.target_handler_name;
  const isVirtualObject =
    invocation.target_service_ty === 'virtual_object' &&
    typeof serviceKey === 'string';
  const isWorkflow =
    invocation.target_service_ty === 'workflow' &&
    typeof serviceKey === 'string';
  const restartedFrom =
    invocation.invoked_by === 'restart_as_new'
      ? invocation.restarted_from
      : undefined;
  const subscriptionId =
    invocation.invoked_by === 'subscription'
      ? invocation.invoked_by_subscription_id
      : undefined;
  const entityLink =
    typeof serviceKey === 'string'
      ? getServiceTargetEntityLink({
          baseUrl,
          scope,
          service,
          serviceKey,
          serviceType: invocation.target_service_ty,
        })
      : undefined;

  if (
    !(
      isVirtualObject ||
      isWorkflow ||
      restartedFrom ||
      subscriptionId ||
      restateVersion ||
      idempotencyId ||
      vqueueId ||
      limitKey ||
      traceId
    )
  ) {
    return null;
  }

  return (
    <Card intent="none">
      <CardHeader title="Details" icon={IconName.Info} />
      {isVirtualObject && entityLink && (
        <RelatedEntityRow
          label="Virtual Object"
          icon={IconName.VirtualObject}
          href={entityLink.href}
          ariaLabel={entityLink.ariaLabel}
        >
          <ServiceTarget
            scope={scope}
            service={service}
            serviceKey={serviceKey}
            handler={handler}
            serviceType="VirtualObject"
            showHandler={false}
            links={false}
            density="fit"
            fitIcons
            fitAlign="end"
            endContent={
              <Icon name={IconName.ChevronRight} size="sm" tone="subtle" />
            }
          />
        </RelatedEntityRow>
      )}
      {isWorkflow && entityLink && (
        <RelatedEntityRow
          label="Workflow"
          icon={IconName.Workflow}
          href={entityLink.href}
          ariaLabel={entityLink.ariaLabel}
        >
          <ServiceTarget
            scope={scope}
            service={service}
            serviceKey={serviceKey}
            handler={handler}
            serviceType="Workflow"
            showHandler={false}
            links={false}
            density="fit"
            fitIcons
            fitAlign="end"
            endContent={
              <Icon name={IconName.ChevronRight} size="sm" tone="subtle" />
            }
          />
        </RelatedEntityRow>
      )}
      {restartedFrom && (
        <CardRow
          label={
            <DetailLabel icon={IconName.Restart}>Restarted from</DetailLabel>
          }
        >
          <InvocationId
            id={restartedFrom}
            size="md"
            truncateInMiddle
            popover={false}
            className="max-w-full min-w-0"
          />
        </CardRow>
      )}
      {subscriptionId && <SubscriptionRow subscriptionId={subscriptionId} />}
      {vqueueId && (
        <CardLinkRow
          href={`${baseUrl}/flow-control/vqueues/${vqueueId}`}
          aria-label={`Open VQueue ${vqueueId}`}
          label={
            <DetailLabel icon={IconName.Layers} iconClassName="rotate-90">
              VQueue
            </DetailLabel>
          }
        >
          <span className={detailLinkValueStyles({ alignEnd: true })}>
            <VQueueIdDisplay
              id={vqueueId}
              truncateInMiddle
              className="max-w-full min-w-0 text-xs"
            />
          </span>
        </CardLinkRow>
      )}
      {limitKey && (
        <CardRow
          label={<DetailLabel icon={IconName.LimitKey}>Limit key</DetailLabel>}
        >
          <LimitKey value={limitKey} className="ml-1" />
        </CardRow>
      )}
      {idempotencyId && (
        <CardRow
          label={
            <DetailLabel icon={IconName.IdempotencyKey}>
              Idempotency key
            </DetailLabel>
          }
        >
          <CopyValue value={idempotencyId} />
        </CardRow>
      )}
      {traceId && (
        <CardRow
          label={<DetailLabel icon={IconName.Binoculars}>Trace ID</DetailLabel>}
        >
          <CopyValue value={traceId} />
        </CardRow>
      )}
      {restateVersion && (
        <CardRow
          label={
            <DetailLabel icon={IconName.Restate}>
              Created by Restate
            </DetailLabel>
          }
        >
          <CopyValue value={restateVersion} />
        </CardRow>
      )}
    </Card>
  );
}
