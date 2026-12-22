import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Card, CardHeader, CardLinkRow, CardRow } from '@restate/ui-card';
import { Button } from '@restate/ui-button';
import { ErrorBanner } from '@restate/ui-error';
import { Icon, IconName } from '@restate/ui-icons';
import { Skeleton } from '@restate/ui-loading';
import {
  BarTimeSeries,
  ResponsiveChart,
  TimeXAxis,
  Tooltip,
  ValueYAxis,
} from '@restate/ui-charts';
import {
  buildStatusEntries,
  ServiceStatusBar,
  STATUS_LABELS,
} from '@restate/features-status-chart';
import {
  formatNumber,
  formatPercentageWithoutFraction,
} from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { toCompletedInvocationsBucketHref } from '@restate/util-invocation-links';
import { useOverviewContext } from './OverviewContext';
import { TimeRangeDropdown } from './TimeRangeToggle';
import { useCompletedTimeline } from './useCompletedTimeline';
import {
  COMPLETED_TIMELINE_OUTCOMES,
  COMPLETED_TIMELINE_RANGES,
  getCompletedTimelineAxis,
  getCompletionsByService,
  stackCompletedTimelineRows,
  type CompletedTimelineOutcome,
  type CompletedTimelineRow,
  type ServiceCompletions,
} from './completedTimeline';

type CompletedView = 'time' | 'service';

const VISIBLE_SERVICES = 6;

const COMPLETED_NOUN = {
  one: 'completed invocation',
  other: 'completed invocations',
};

const OUTCOME_COLORS: Record<CompletedTimelineOutcome, string> = {
  succeeded: 'var(--background-color-success)',
  failed: 'var(--background-color-danger)',
  cancelled: 'var(--background-color-neutral)',
  killed: 'var(--background-color-neutral-strong)',
};

const legendItemStyles = tv({
  base: 'inline-flex items-center gap-1.5',
  variants: {
    isHidden: {
      true: 'text-subtle line-through decoration-1',
    },
  },
});

const failedShareStyles = tv({
  base: 'w-24 shrink-0 text-right text-2xs whitespace-nowrap tabular-nums',
  variants: {
    hasFailures: {
      true: 'text-tertiary',
      false: 'text-subtle',
    },
  },
});

function getLegendDotStyle(
  outcome: CompletedTimelineOutcome,
  isHidden: boolean,
) {
  const color = OUTCOME_COLORS[outcome];
  return isHidden
    ? {
        boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${color} 45%, transparent)`,
      }
    : {
        backgroundColor: `color-mix(in oklab, ${color} 28%, transparent)`,
        boxShadow: `inset 0 0 0 1.5px ${color}`,
      };
}

function isOutcome(status: string): status is CompletedTimelineOutcome {
  return (COMPLETED_TIMELINE_OUTCOMES as readonly string[]).includes(status);
}

function ServiceCompletionsRow({
  completions,
  max,
  visibleOutcomes,
  rangeLabel,
  toHref,
}: {
  completions: ServiceCompletions;
  max: number;
  visibleOutcomes: readonly CompletedTimelineOutcome[];
  rangeLabel: string;
  toHref: (
    service: string,
    outcomes: readonly CompletedTimelineOutcome[],
  ) => string;
}) {
  const { service, total, all, outcomes } = completions;
  const href = toHref(service, visibleOutcomes);
  const failed = formatPercentageWithoutFraction(
    all ? outcomes.failed / all : 0,
  );

  return (
    <CardLinkRow
      href={href}
      aria-label={`${service}: ${formatNumber(total)} shown, ${failed} failed overall`}
    >
      <span className="flex min-w-0 grow basis-full items-center gap-3">
        <span className="w-24 shrink-0 truncate text-xs font-medium text-secondary sm:w-36">
          {service}
        </span>
        <span className="min-w-0 flex-auto">
          <span
            className="block min-w-3"
            style={{ width: `${(total / max) * 100}%` }}
          >
            <ServiceStatusBar
              serviceName={service}
              statusEntries={buildStatusEntries(
                visibleOutcomes.map((outcome) => ({
                  status: outcome,
                  count: outcomes[outcome],
                })),
              )}
              rangeLabel={rangeLabel}
              noun={COMPLETED_NOUN}
              totalLink={href}
              getStatusLink={(status) =>
                toHref(service, isOutcome(status) ? [status] : visibleOutcomes)
              }
            />
          </span>
        </span>
        <span className="w-12 shrink-0 text-right text-xs text-tertiary tabular-nums">
          {formatNumber(total, true)}
        </span>
        <span
          className={failedShareStyles({ hasFailures: outcomes.failed > 0 })}
        >
          {failed} failed overall
        </span>
      </span>
    </CardLinkRow>
  );
}

export function CompletedTimelineCard({
  className,
  asOf,
  isDeferred,
}: {
  className?: string;
  asOf: string;
  isDeferred: boolean;
}) {
  const { baseUrl, linkParams } = useOverviewContext();
  const navigate = useNavigate();
  const [isRequested, setIsRequested] = useState(!isDeferred);
  if (!isDeferred && !isRequested) setIsRequested(true);
  const timeline = useCompletedTimeline(asOf, isRequested);
  const [view, setView] = useState<CompletedView>('time');
  const [showsAllServices, setShowsAllServices] = useState(false);
  const [hiddenOutcomes, setHiddenOutcomes] = useState<
    CompletedTimelineOutcome[]
  >([]);
  const visibleOutcomes = useMemo(
    () =>
      COMPLETED_TIMELINE_OUTCOMES.filter(
        (outcome) => !hiddenOutcomes.includes(outcome),
      ),
    [hiddenOutcomes],
  );
  const rows = useMemo(
    () => stackCompletedTimelineRows(timeline.rows, visibleOutcomes),
    [timeline.rows, visibleOutcomes],
  );
  const services = useMemo(
    () => getCompletionsByService(timeline.services, visibleOutcomes),
    [timeline.services, visibleOutcomes],
  );
  const range =
    COMPLETED_TIMELINE_RANGES.find(({ value }) => value === timeline.range) ??
    COMPLETED_TIMELINE_RANGES[1];
  const windowStart = timeline.window.starts[0] ?? timeline.window.end;
  const axis = getCompletedTimelineAxis(rows);
  const isEmpty =
    !timeline.isLoading && !timeline.isError && timeline.totals.total === 0;
  const isPending =
    timeline.isLoading || (view === 'service' && !timeline.services);
  const showsServices =
    view === 'service' && !isPending && !timeline.isError && !isEmpty;
  const hiddenServices = Math.max(services.length - VISIBLE_SERVICES, 0);
  const visibleServices = showsAllServices
    ? services
    : services.slice(0, VISIBLE_SERVICES);
  const toggleOutcome = (outcome: CompletedTimelineOutcome) =>
    setHiddenOutcomes((hidden) =>
      hidden.includes(outcome)
        ? hidden.filter((hiddenOutcome) => hiddenOutcome !== outcome)
        : [...hidden, outcome],
    );
  const toServiceHref = (
    service: string,
    outcomes: readonly CompletedTimelineOutcome[],
  ) =>
    toCompletedInvocationsBucketHref(baseUrl, {
      start: new Date(windowStart),
      end: new Date(timeline.window.end),
      outcomes,
      service,
      existingParams: linkParams,
    });

  const legend = (
    <div
      role="group"
      aria-label="Outcomes shown"
      className="ml-auto flex flex-wrap items-center justify-end gap-0.5"
    >
      {COMPLETED_TIMELINE_OUTCOMES.map((outcome) => {
        const isHidden = hiddenOutcomes.includes(outcome);
        return (
          <Button
            key={outcome}
            variant="ghost"
            size="xs"
            aria-pressed={!isHidden}
            onClick={() => toggleOutcome(outcome)}
          >
            <span className={legendItemStyles({ isHidden })}>
              <span
                aria-hidden
                className="h-2 w-2 shrink-0 rounded-full"
                style={getLegendDotStyle(outcome, isHidden)}
              />
              {STATUS_LABELS[outcome] ?? outcome}
            </span>
          </Button>
        );
      })}
    </div>
  );

  const rangeDropdown = (
    <TimeRangeDropdown
      title="Time range"
      ranges={COMPLETED_TIMELINE_RANGES}
      value={timeline.range}
      onChange={timeline.setRange}
    />
  );

  return (
    <Card className={className}>
      <CardHeader
        title="Completed invocations"
        tabs={[
          { id: 'time', title: range.title },
          { id: 'service', title: 'By service' },
        ]}
        selectedTab={view}
        onTabChange={(tab) => {
          if (showsAllServices) setShowsAllServices(false);
          setView(tab as CompletedView);
        }}
        action={rangeDropdown}
      />
      {showsServices ? (
        <>
          <div className="px-3 py-2">{legend}</div>
          {visibleServices.length === 0 ? (
            <CardRow>
              <span className="text-xs text-muted">
                No completed invocations with the outcomes shown.
              </span>
            </CardRow>
          ) : (
            visibleServices.map((completions) => (
              <ServiceCompletionsRow
                key={completions.service}
                completions={completions}
                max={services[0]?.total ?? completions.total}
                visibleOutcomes={visibleOutcomes}
                rangeLabel={range.contextLabel}
                toHref={toServiceHref}
              />
            ))
          )}
          {hiddenServices > 0 && (
            <CardRow>
              <Button
                variant="ghost"
                onClick={() => setShowsAllServices(!showsAllServices)}
              >
                <Icon
                  name={
                    showsAllServices ? IconName.ChevronUp : IconName.ChevronDown
                  }
                  size="xs"
                />
                {showsAllServices
                  ? 'Show less'
                  : `Show ${formatNumber(hiddenServices)} more`}
              </Button>
            </CardRow>
          )}
        </>
      ) : (
        <div className="flex min-h-52 flex-auto flex-col gap-2 px-3 pt-2 pb-3">
          {timeline.isError ? (
            <ErrorBanner error={timeline.error} className="m-1" />
          ) : !isRequested ? (
            <div className="flex flex-auto flex-col items-center justify-center gap-2 px-4 text-xs text-muted">
              Reading this many completions can be slow.
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setIsRequested(true)}
              >
                Load chart
              </Button>
            </div>
          ) : isPending ? (
            <Skeleton shape="block" className="m-1 h-44 w-auto" />
          ) : isEmpty ? (
            <p className="flex flex-auto items-center justify-center px-4 text-xs text-muted">
              No retained completions in the {range.contextLabel.toLowerCase()}.
            </p>
          ) : (
            <>
              {legend}
              <div className="min-h-44 min-w-0 flex-auto">
                <ResponsiveChart<CompletedTimelineRow> data={rows}>
                  <TimeXAxis
                    dataKey="start"
                    min={windowStart}
                    max={timeline.window.end}
                  />
                  <ValueYAxis
                    min={0}
                    max={axis.max}
                    interval={axis.interval}
                    labelFormatter={(value) => formatNumber(value, true)}
                  />
                  <Tooltip
                    trigger="item"
                    formatValue={(value) => formatNumber(value)}
                    series={visibleOutcomes.map((outcome) => ({
                      dataKey: outcome,
                      label: STATUS_LABELS[outcome] ?? outcome,
                      color: OUTCOME_COLORS[outcome],
                    }))}
                  />
                  {visibleOutcomes.map((outcome) => (
                    <BarTimeSeries<CompletedTimelineRow>
                      key={outcome}
                      id={outcome}
                      name={STATUS_LABELS[outcome] ?? outcome}
                      variant="glass"
                      dataKey={outcome}
                      stackStartKey={`${outcome}Start`}
                      stackTotalKey="total"
                      startRangeKey="start"
                      endRangeKey="end"
                      color={OUTCOME_COLORS[outcome]}
                      onSelect={({ data }) =>
                        navigate(
                          toCompletedInvocationsBucketHref(baseUrl, {
                            start: new Date(data.start),
                            end: new Date(data.end),
                            outcome,
                            existingParams: linkParams,
                          }),
                        )
                      }
                    />
                  ))}
                </ResponsiveChart>
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
