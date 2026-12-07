import { useState } from 'react';
import { Badge, type BadgeIntent } from '@restate/ui-badge';
import { Button } from '@restate/ui-button';
import { Callout } from '@restate/ui-callout';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { ErrorBanner } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { Skeleton } from '@restate/ui-loading';
import { MetricComparison } from '@restate/ui-metric-comparison';
import { ServiceTarget } from '@restate/features-service-target';
import { formatNumber, formatRoundedDuration } from '@restate/util-intl';
import {
  toCompletedInvocationsBucketHref,
  toDeploymentInvocationsHref,
  toServiceAndHandlerStatusInvocationsHref,
  toServiceStatusInvocationsHref,
} from '@restate/util-invocation-links';
import { useOverviewContext } from './OverviewContext';
import {
  getAttentionItems,
  getCollapsedItems,
  KIND_SECTION,
  SECTIONS,
  type AttentionItem,
  type AttentionKind,
  type AttentionSection,
} from './needsAttention';

const HOUR_MS = 60 * 60_000;

const SECTION_LABELS: Record<AttentionSection, string> = {
  blocking: 'Blocking other invocations',
  stuck: "Won't recover without you",
  failing: 'Failing more than usual',
  recovering: 'May recover on its own',
};

const SECTION_INTENTS: Record<AttentionSection, BadgeIntent> = {
  blocking: 'warning',
  stuck: 'warning',
  failing: 'danger',
  recovering: 'neutral',
};

const KIND_LABELS: Record<AttentionKind, string> = {
  blocking: 'waiting',
  waiting: 'waiting',
  paused: 'paused',
  'removed-deployment': 'on removed deployment',
  failed: 'failed in 1h',
  retrying: 'backing off',
  'retrying-running': 'retrying while running',
  'running-long': 'running 15+ min',
};

const LINK_STATUSES: Partial<Record<AttentionKind, string>> = {
  paused: 'paused',
  retrying: 'backing-off',
  'retrying-running': 'running',
  'running-long': 'running',
  waiting: 'inbox',
};

const FALLBACK_CAUSES: Partial<Record<AttentionKind, string>> = {
  paused: 'Paused until someone resumes them',
  retrying: 'Waiting for the next attempt after a failure',
  'retrying-running': 'Running again after failed attempts',
  'running-long': 'Running without errors for over 15 min',
  failed: 'Failed in the last hour',
};

const UNAVAILABLE_LABELS: Record<string, string> = {
  running: 'running invocations',
  failures: 'failures in the last hour',
  deployments: 'removed deployments',
  holders: 'lock holders',
  blocked: 'what queues wait for',
};

function formatPercent(rate: number) {
  const percent = rate * 100;
  return `${formatNumber(percent < 10 ? Math.round(percent * 10) / 10 : Math.round(percent))}%`;
}

function getHolderStatuses({ holderStatuses = [] }: AttentionItem) {
  const known = holderStatuses.filter((status) => status !== 'unknown');
  return known.length > 0 ? known : 'inbox';
}

function getHref(
  item: AttentionItem,
  baseUrl: string,
  linkParams: URLSearchParams,
  asOf: string | undefined,
) {
  const options = { existingParams: linkParams };
  if (item.kind === 'removed-deployment' && item.deployment) {
    return toDeploymentInvocationsHref(baseUrl, item.deployment, {
      ...options,
      notCompletedOnly: true,
    });
  }
  if (item.kind === 'failed') {
    const end = asOf ? new Date(asOf) : new Date();
    return toCompletedInvocationsBucketHref(baseUrl, {
      start: new Date(end.getTime() - HOUR_MS),
      end,
      outcome: 'failed',
      service: item.service,
      handler: item.handler,
      ...options,
    });
  }
  const status =
    item.kind === 'blocking'
      ? getHolderStatuses(item)
      : LINK_STATUSES[item.kind];
  if (!status)
    return toServiceStatusInvocationsHref(
      baseUrl,
      item.service,
      'inbox',
      options,
    );
  return item.handler
    ? toServiceAndHandlerStatusInvocationsHref(
        baseUrl,
        item.service,
        item.handler,
        status,
        options,
      )
    : toServiceStatusInvocationsHref(baseUrl, item.service, status, options);
}

function Cause({ item }: { item: AttentionItem }) {
  if (item.kind === 'removed-deployment') {
    return (
      <>
        {item.deployments && item.deployments > 1
          ? `Pinned to ${item.deployments} removed deployments, such as `
          : 'Pinned to the removed deployment '}
        <code className="font-mono">{item.deployment}</code>
      </>
    );
  }
  const { error } = item;
  if (error) {
    const showCode =
      error.code !== undefined &&
      error.code !== 500 &&
      !error.message.includes(String(error.code));
    return (
      <>
        {showCode && (
          <code className="mr-1.5 font-mono text-subtle">{error.code}</code>
        )}
        {error.message}
      </>
    );
  }
  return <>{item.reason ?? FALLBACK_CAUSES[item.kind] ?? ''}</>;
}

function Meta({
  item,
  asOf,
  className,
}: {
  item: AttentionItem;
  asOf?: string;
  className?: string;
}) {
  if (item.kind === 'failed' && item.failureRate !== undefined) {
    const ratio =
      item.usualFailureRate && item.usualFailureRate > 0
        ? Math.round(item.failureRate / item.usualFailureRate)
        : undefined;
    return (
      <MetricComparison
        className={className}
        size="xs"
        decorative
        label="Failed calls"
        value={formatPercent(item.failureRate)}
        qualifier="of calls"
        ratio={ratio}
        average={
          item.usualFailureRate !== undefined
            ? formatPercent(item.usualFailureRate)
            : undefined
        }
      />
    );
  }
  const asOfTime = asOf ? Date.parse(asOf) : NaN;
  const oldest =
    item.oldestAt && Number.isFinite(asOfTime)
      ? formatRoundedDuration(asOfTime - Date.parse(item.oldestAt))
      : undefined;
  const parts = [
    item.recent === undefined
      ? undefined
      : item.recent > 0
        ? `+${formatNumber(item.recent)} in 1h`
        : 'none new',
    oldest && `oldest ${oldest}`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <span
      className={[
        'text-2xs whitespace-nowrap text-subtle tabular-nums',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {parts.join(' · ')}
    </span>
  );
}

function AttentionRow({
  item,
  href,
  asOf,
}: {
  item: AttentionItem;
  href: string;
  asOf?: string;
}) {
  const section = KIND_SECTION[item.kind];
  const count = `${formatNumber(item.count)} ${KIND_LABELS[item.kind]}`;
  return (
    <CardLinkRow
      href={href}
      aria-label={`${count}: ${item.service}${item.handler ? ` / ${item.handler}` : ''}`}
    >
      <span className="flex min-w-0 flex-auto flex-col gap-1 py-1">
        <ServiceTarget
          service={item.service}
          handler={item.handler}
          showHandler={Boolean(item.handler)}
          links={false}
          className="max-w-full"
        />
        <span className="line-clamp-2 pl-0.5 text-2xs wrap-anywhere text-subtle">
          <Cause item={item} />
        </span>
        <Meta
          item={item}
          asOf={asOf}
          className="pl-0.5 @min-[28rem]/attention:hidden"
        />
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 py-1">
        <Badge intent={SECTION_INTENTS[section]} size="xs">
          {count}
        </Badge>
        <Meta
          item={item}
          asOf={asOf}
          className="hidden @min-[28rem]/attention:inline-flex"
        />
      </span>
    </CardLinkRow>
  );
}

export function NeedsAttentionCard({ className }: { className?: string }) {
  const {
    baseUrl,
    linkParams,
    attentionGroups,
    attentionAsOf,
    attentionUnavailable,
    waitingServices,
    waitingAsOf,
    isAttentionLoading,
    isAttentionError,
    attentionError,
    refetchAttention,
  } = useOverviewContext();
  const [isExpanded, setIsExpanded] = useState(false);
  const items = getAttentionItems(
    attentionGroups ?? [],
    waitingServices ?? [],
    waitingAsOf,
  );
  const collapsed = getCollapsedItems(items);
  const visible = isExpanded ? items : collapsed;
  const hidden = items.length - collapsed.length;
  const asOf = attentionAsOf ?? waitingAsOf;
  const unavailable = attentionUnavailable.map(
    (check) => UNAVAILABLE_LABELS[check] ?? check,
  );

  return (
    <Card className={className}>
      <CardHeader title="Needs attention" />
      {isAttentionError ? (
        <div className="p-2">
          <ErrorBanner error={attentionError} />
        </div>
      ) : isAttentionLoading ? (
        Array.from({ length: 3 }, (_, index) => (
          <CardRow key={index}>
            <Skeleton shape="text" className="h-3 w-full" />
          </CardRow>
        ))
      ) : (
        <>
          {unavailable.length > 0 && (
            <div className="p-2">
              <Callout intent="warning" title="Some checks could not run">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  Missing: {unavailable.join(', ')}.
                  <Button
                    variant="secondary"
                    onClick={() => refetchAttention()}
                  >
                    Retry
                  </Button>
                </span>
              </Callout>
            </div>
          )}
          {visible.length === 0 ? (
            unavailable.length === 0 && (
              <CardRow>
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <Icon name={IconName.CircleCheck} size="sm" tone="subtle" />
                  Nothing needs attention right now.
                </span>
              </CardRow>
            )
          ) : (
            <div className="@container/attention flex flex-col py-1">
              {SECTIONS.map((section) => {
                const rows = visible.filter(
                  (item) => KIND_SECTION[item.kind] === section,
                );
                if (rows.length === 0) return null;
                return (
                  <section key={section} className="flex flex-col">
                    <h4 className="px-3 pt-2 pb-0.5 text-2xs font-medium text-muted">
                      {SECTION_LABELS[section]}
                    </h4>
                    {rows.map((item) => (
                      <AttentionRow
                        key={`${item.kind}\x00${item.service}\x00${item.handler ?? ''}`}
                        item={item}
                        asOf={asOf}
                        href={getHref(item, baseUrl, linkParams, asOf)}
                      />
                    ))}
                  </section>
                );
              })}
            </div>
          )}
          {hidden > 0 && (
            <CardRow>
              <Button
                variant="ghost"
                onClick={() => setIsExpanded((expanded) => !expanded)}
              >
                <Icon
                  name={isExpanded ? IconName.ChevronUp : IconName.ChevronDown}
                  size="xs"
                />
                {isExpanded ? 'Show less' : `Show ${formatNumber(hidden)} more`}
              </Button>
            </CardRow>
          )}
        </>
      )}
    </Card>
  );
}
