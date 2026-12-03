import { Badge, type BadgeIntent } from '@restate/ui-badge';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { ErrorBanner } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { Skeleton } from '@restate/ui-loading';
import { formatNumber } from '@restate/util-intl';
import {
  toServiceAndHandlerStatusInvocationsHref,
  toServiceStatusInvocationsHref,
} from '@restate/util-invocation-links';
import { useOverviewContext } from './OverviewContext';
import { getAttentionItems, type AttentionItem } from './needsAttention';
import { formatOldestWait } from './waitingTimes';

const VISIBLE_ITEMS = 6;

const KINDS: Record<
  AttentionItem['kind'],
  {
    icon: IconName;
    status: string;
    label: string;
    intent: BadgeIntent;
    fallback?: string;
  }
> = {
  paused: {
    icon: IconName.CirclePause,
    status: 'paused',
    label: 'paused',
    intent: 'warning',
    fallback: 'Paused until someone resumes them',
  },
  retrying: {
    icon: IconName.Retry,
    status: 'backing-off',
    label: 'retrying',
    intent: 'warning',
    fallback: 'Waiting for the next attempt after a failure',
  },
  waiting: {
    icon: IconName.Hourglass,
    status: 'inbox',
    label: 'waiting',
    intent: 'neutral',
  },
};

function getItemHref(
  baseUrl: string,
  item: AttentionItem,
  linkParams: URLSearchParams,
) {
  const { status } = KINDS[item.kind];
  return item.handler
    ? toServiceAndHandlerStatusInvocationsHref(
        baseUrl,
        item.service,
        item.handler,
        status,
        { existingParams: linkParams },
      )
    : toServiceStatusInvocationsHref(baseUrl, item.service, status, {
        existingParams: linkParams,
      });
}

function getItemDetail(item: AttentionItem, asOf: string | undefined) {
  if (item.kind === 'waiting') {
    const wait = formatOldestWait(item.oldestDueAt, asOf);
    return [wait && `Waiting up to ${wait}`, item.reason]
      .filter(Boolean)
      .join(' · ');
  }
  return item.error?.message ?? KINDS[item.kind].fallback;
}

export function NeedsAttentionCard({ className }: { className?: string }) {
  const {
    baseUrl,
    linkParams,
    attentionGroups,
    waitingServices,
    waitingAsOf,
    isAttentionLoading,
    isAttentionError,
    attentionError,
  } = useOverviewContext();
  const items = getAttentionItems(
    attentionGroups ?? [],
    waitingServices ?? [],
    waitingAsOf,
  );
  const visible = items.slice(0, VISIBLE_ITEMS);
  const hidden = items.length - visible.length;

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
            <Skeleton shape="text" className="w-full" />
          </CardRow>
        ))
      ) : visible.length === 0 ? (
        <CardRow>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Icon name={IconName.CircleCheck} size="sm" tone="subtle" />
            Nothing needs attention right now.
          </span>
        </CardRow>
      ) : (
        <>
          {visible.map((item) => {
            const kind = KINDS[item.kind];
            const detail = getItemDetail(item, waitingAsOf);
            const count = `${formatNumber(item.count)} ${kind.label}`;
            const target = item.handler
              ? `${item.service} / ${item.handler}`
              : item.service;
            return (
              <CardLinkRow
                key={`${item.kind}\x00${item.service}\x00${item.handler ?? ''}`}
                href={getItemHref(baseUrl, item, linkParams)}
                aria-label={`${target}: ${count}`}
              >
                <Icon name={kind.icon} size="sm" tone="tertiary" />
                <span className="flex min-w-0 grow basis-full flex-col py-0.5">
                  <span className="truncate text-xs font-medium text-secondary">
                    {item.service}
                    {item.handler && (
                      <span className="font-normal text-tertiary">
                        {' / '}
                        {item.handler}
                      </span>
                    )}
                  </span>
                  {detail && (
                    <span className="truncate text-2xs text-subtle">
                      {detail}
                    </span>
                  )}
                </span>
                <span className="shrink-0 whitespace-nowrap">
                  <Badge intent={kind.intent} size="xs">
                    {count}
                  </Badge>
                </span>
              </CardLinkRow>
            );
          })}
          {hidden > 0 && (
            <CardRow>
              <span className="text-2xs text-subtle">
                {hidden === 1
                  ? '1 more needs attention.'
                  : `${formatNumber(hidden)} more need attention.`}
              </span>
            </CardRow>
          )}
        </>
      )}
    </Card>
  );
}
