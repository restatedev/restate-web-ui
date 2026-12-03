import { useBusiestKeysV2 } from '@restate/data-access-admin-api-hooks';
import { getOverviewRefreshMeta } from '@restate/data-access-admin-api';
import type { components } from '@restate/data-access-admin-api-spec';
import { virtualObjectInstanceHref } from '@restate/features-virtual-object-instance';
import { workflowRunHref } from '@restate/features-workflow-run';
import { Badge } from '@restate/ui-badge';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { ErrorBanner } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { Skeleton } from '@restate/ui-loading';
import { InlineTooltip } from '@restate/ui-tooltip';
import {
  formatNumber,
  formatPercentageWithoutFraction,
  formatPlurals,
} from '@restate/util-intl';
import { toTargetInvocationsHref } from '@restate/util-invocation-links';
import { useOverviewContext } from './OverviewContext';
import { getOverviewRefetchInterval } from './overviewPolling';

type BusiestKey = components['schemas']['BusiestKeyV2'];

function getKeyHref(
  baseUrl: string,
  target: BusiestKey,
  serviceType: string | undefined,
  linkParams: URLSearchParams,
) {
  const { service, key, scope } = target;
  if (key && serviceType === 'VirtualObject') {
    return virtualObjectInstanceHref(baseUrl, { service, key, scope });
  }
  if (key && serviceType === 'Workflow') {
    return workflowRunHref(baseUrl, { service, id: key, scope });
  }
  return toTargetInvocationsHref(baseUrl, {
    service,
    key,
    scope,
    existingParams: linkParams,
  });
}

function getKeyIcon(target: BusiestKey, serviceType: string | undefined) {
  if (!target.key) return IconName.Scope;
  return serviceType === 'Workflow'
    ? IconName.Workflow
    : IconName.VirtualObject;
}

export function BusiestKeysCard({ className }: { className?: string }) {
  const { baseUrl, linkParams, servicesMap } = useOverviewContext();
  const { data, isPending, isError, error } = useBusiestKeysV2({
    refetchInterval: (query) =>
      getOverviewRefetchInterval(query.state.data?.queryDurationMs ?? 0, false),
    refetchOnWindowFocus: false,
    meta: getOverviewRefreshMeta(),
  });
  const keys = data?.keys ?? [];

  return (
    <Card className={className}>
      <CardHeader
        title="Busiest keys"
        titleAddon={
          <InlineTooltip
            variant="indicator-button"
            ariaLabel="About busiest keys"
            description="Keys and scopes with the most actions in the last minute, counted by each partition. The counts are approximate and never higher than the real ones."
          />
        }
      />
      {isError ? (
        <div className="p-2">
          <ErrorBanner error={error} />
        </div>
      ) : isPending ? (
        Array.from({ length: 3 }, (_, index) => (
          <CardRow key={index}>
            <Skeleton shape="text" className="w-full" />
          </CardRow>
        ))
      ) : keys.length === 0 ? (
        <CardRow>
          <span className="text-xs text-muted">
            No busy keys in the last minute.
          </span>
        </CardRow>
      ) : (
        keys.map((target) => {
          const serviceType = servicesMap.get(target.service)?.ty;
          const actions = `${formatNumber(target.actions, true)} ${formatPlurals(
            target.actions,
            { one: 'action', other: 'actions' },
          )}`;
          const name = [
            target.scope && `Scope ${target.scope} ·`,
            target.service,
            target.key && `/ ${target.key}`,
          ]
            .filter(Boolean)
            .join(' ');
          const detail = [
            target.scope && `Scope ${target.scope}`,
            `${formatPercentageWithoutFraction(target.partitionShare)} of its partition`,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <CardLinkRow
              key={`${target.scope ?? ''}\x00${target.service}\x00${target.key ?? ''}`}
              href={getKeyHref(baseUrl, target, serviceType, linkParams)}
              aria-label={`${name}: ${actions}`}
            >
              <Icon
                name={getKeyIcon(target, serviceType)}
                size="sm"
                tone="tertiary"
              />
              <span className="flex min-w-0 grow basis-full flex-col py-0.5">
                <span className="truncate text-xs font-medium text-secondary">
                  {target.service}
                  {target.key && (
                    <span className="font-normal text-tertiary">
                      {' / '}
                      {target.key}
                    </span>
                  )}
                </span>
                <span className="truncate text-2xs text-subtle">{detail}</span>
              </span>
              <span className="shrink-0 whitespace-nowrap">
                <Badge intent="neutral" size="xs">
                  {actions}
                </Badge>
              </span>
            </CardLinkRow>
          );
        })
      )}
    </Card>
  );
}
