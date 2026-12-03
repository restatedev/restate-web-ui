import {
  buildStatusEntries,
  ServiceStatusBar,
} from '@restate/features-status-chart';
import { toCompletedInvocationsBucketHref } from '@restate/util-invocation-links';
import { tv } from '@restate/util-styles';
import { InvocationCountCell } from './InvocationCountCell';
import {
  COMPLETED_TIMELINE_OUTCOMES,
  type CompletedOutcomeCounts,
  type CompletedTimelineOutcome,
  type ServiceCompletions,
} from './completedTimeline';

export type CompletedColumn = {
  byService: Map<string, ServiceCompletions>;
  start: number;
  end: number;
  rangeLabel: string;
  isLoading: boolean;
  isError: boolean;
};

const styles = tv({ base: 'ml-auto min-w-3' });

function isOutcome(status: string): status is CompletedTimelineOutcome {
  return (COMPLETED_TIMELINE_OUTCOMES as readonly string[]).includes(status);
}

export function getOutcomeEntries(counts?: CompletedOutcomeCounts) {
  return buildStatusEntries(
    COMPLETED_TIMELINE_OUTCOMES.map((outcome) => ({
      status: outcome,
      count: counts?.outcomes[outcome] ?? 0,
    })),
  );
}

export function CompletedInvocationsCell({
  serviceName,
  handlerName,
  completed,
  baseUrl,
  linkParams,
}: {
  serviceName: string;
  handlerName?: string;
  completed: CompletedColumn;
  baseUrl: string;
  linkParams?: URLSearchParams;
}) {
  const service = completed.byService.get(serviceName);
  const counts = handlerName ? service?.handlers.get(handlerName) : service;
  const total = counts?.total ?? 0;
  const label = handlerName ? `${serviceName}/${handlerName}` : serviceName;
  const toHref = (outcome?: CompletedTimelineOutcome) =>
    toCompletedInvocationsBucketHref(baseUrl, {
      start: new Date(completed.start),
      end: new Date(completed.end),
      outcome,
      service: serviceName,
      handler: handlerName,
      existingParams: linkParams,
    });
  const bar = (
    <ServiceStatusBar
      serviceName={serviceName}
      handlerName={handlerName}
      statusEntries={getOutcomeEntries(counts)}
      isLoading={completed.isLoading}
      rangeLabel={completed.rangeLabel}
      ariaLabel={`Completed invocation outcomes for ${label}`}
      totalLink={toHref()}
      getStatusLink={(status) => toHref(isOutcome(status) ? status : undefined)}
    />
  );

  return (
    <InvocationCountCell
      label={label}
      noun="completed invocations"
      count={total}
      isLoading={completed.isLoading}
      isError={completed.isError}
    >
      {handlerName ? (
        <div
          className={styles()}
          style={{
            width: `${(service?.total ? Math.min(1, total / service.total) : 0) * 100}%`,
          }}
        >
          {bar}
        </div>
      ) : (
        bar
      )}
    </InvocationCountCell>
  );
}
