import {
  Card,
  CardHeader,
  CardHeaderLink,
  CardLinkRow,
  CardRow,
} from '@restate/ui-card';
import { ErrorBanner } from '@restate/ui-error';
import { Skeleton } from '@restate/ui-loading';
import { formatNumber } from '@restate/util-intl';
import {
  toInvocationsHref,
  toServiceStatusInvocationsHref,
} from '@restate/util-invocation-links';
import { useOverviewContext } from './OverviewContext';
import {
  formatOldestWait,
  getWaitingReason,
  sortWaitingServices,
} from './waitingTimes';

const VISIBLE_SERVICES = 5;

export function WaitingToRunCard({ className }: { className?: string }) {
  const {
    baseUrl,
    linkParams,
    waitingServices,
    waitingAsOf,
    isWaitingLoading,
    isWaitingError,
    waitingError,
  } = useOverviewContext();
  const services = sortWaitingServices(waitingServices ?? []);
  const visible = services.slice(0, VISIBLE_SERVICES);
  const hidden = services.length - visible.length;

  return (
    <Card className={className}>
      <CardHeader
        title="Waiting to run"
        action={
          <CardHeaderLink
            href={toInvocationsHref(baseUrl, 'inbox', {
              existingParams: linkParams,
            })}
          >
            View all
          </CardHeaderLink>
        }
      />
      {isWaitingError ? (
        <div className="p-2">
          <ErrorBanner error={waitingError} />
        </div>
      ) : isWaitingLoading ? (
        Array.from({ length: 3 }, (_, index) => (
          <CardRow key={index}>
            <Skeleton shape="text" className="w-full" />
          </CardRow>
        ))
      ) : visible.length === 0 ? (
        <CardRow>
          <span className="text-xs text-muted">Nothing is waiting to run.</span>
        </CardRow>
      ) : (
        <>
          {visible.map((service) => {
            const reason = getWaitingReason(service.blocked);
            const oldestWait = formatOldestWait(
              service.oldestDueAt,
              waitingAsOf,
            );
            return (
              <CardLinkRow
                key={service.service}
                href={toServiceStatusInvocationsHref(
                  baseUrl,
                  service.service,
                  'inbox',
                  { existingParams: linkParams },
                )}
                aria-label={`${service.service}: ${formatNumber(service.due)} due`}
              >
                <span className="flex min-w-0 flex-auto flex-col py-0.5">
                  <span className="truncate text-xs font-medium text-secondary">
                    {service.service}
                  </span>
                  {reason && (
                    <span className="truncate text-2xs text-subtle">
                      {reason}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-xs text-tertiary tabular-nums">
                  {formatNumber(service.due)} due
                </span>
                <span className="w-24 shrink-0 text-right text-2xs whitespace-nowrap text-subtle tabular-nums">
                  {oldestWait && `oldest ${oldestWait}`}
                </span>
              </CardLinkRow>
            );
          })}
          {hidden > 0 && (
            <CardRow>
              <span className="text-2xs text-subtle">
                {hidden === 1
                  ? '1 more service waits less.'
                  : `${formatNumber(hidden)} more services wait less.`}
              </span>
            </CardRow>
          )}
        </>
      )}
    </Card>
  );
}
