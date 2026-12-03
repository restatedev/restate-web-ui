import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Card, CardHeader } from '@restate/ui-card';
import { Button } from '@restate/ui-button';
import { ErrorBanner } from '@restate/ui-error';
import { Skeleton } from '@restate/ui-loading';
import {
  BarTimeSeries,
  ResponsiveChart,
  TimeXAxis,
  Tooltip,
  ValueYAxis,
} from '@restate/ui-charts';
import { STATUS_LABELS } from '@restate/features-status-chart';
import { formatNumber } from '@restate/util-intl';
import { tv } from '@restate/util-styles';
import { toCompletedInvocationsBucketHref } from '@restate/util-invocation-links';
import { useOverviewContext } from './OverviewContext';
import { TimeRangeDropdown } from './TimeRangeToggle';
import { useCompletedTimeline } from './useCompletedTimeline';
import {
  COMPLETED_TIMELINE_OUTCOMES,
  COMPLETED_TIMELINE_RANGES,
  getCompletedBucketOutcome,
  getCompletedTimelineAxis,
  stackCompletedTimelineRows,
  type CompletedTimelineOutcome,
  type CompletedTimelineRow,
} from './completedTimeline';

const OUTCOME_COLORS: Record<CompletedTimelineOutcome, string> = {
  succeeded: 'var(--background-color-success)',
  failed: 'var(--background-color-danger)',
  cancelled: 'var(--background-color-neutral)',
  killed: 'var(--background-color-neutral-strong)',
};

const legendItemStyles = tv({
  base: 'gap-1.5',
  variants: {
    isHidden: {
      true: 'text-subtle line-through decoration-1 hover:text-subtle',
      false: 'text-tertiary',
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

export function CompletedTimelineCard({ className }: { className?: string }) {
  const { baseUrl, linkParams } = useOverviewContext();
  const navigate = useNavigate();
  const timeline = useCompletedTimeline();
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
  const range =
    COMPLETED_TIMELINE_RANGES.find(({ value }) => value === timeline.range) ??
    COMPLETED_TIMELINE_RANGES[1];
  const windowStart = timeline.window.starts[0] ?? timeline.window.end;
  const axis = getCompletedTimelineAxis(rows);
  const bucketOutcome = getCompletedBucketOutcome(visibleOutcomes);
  const isEmpty =
    !timeline.isLoading &&
    !timeline.isError &&
    !timeline.needsLoad &&
    timeline.totals.total === 0;
  const toggleOutcome = (outcome: CompletedTimelineOutcome) =>
    setHiddenOutcomes((hidden) =>
      hidden.includes(outcome)
        ? hidden.filter((hiddenOutcome) => hiddenOutcome !== outcome)
        : [...hidden, outcome],
    );

  return (
    <Card className={className}>
      <CardHeader
        title={range.title}
        action={
          <TimeRangeDropdown
            title="Time range"
            ranges={COMPLETED_TIMELINE_RANGES}
            value={timeline.range}
            onChange={timeline.setRange}
          />
        }
      />
      <div className="flex min-h-52 flex-auto flex-col gap-2 px-3 pt-2 pb-3">
        {timeline.isError ? (
          <ErrorBanner error={timeline.error} className="m-1" />
        ) : timeline.needsLoad ? (
          <div className="flex flex-auto flex-col items-center justify-center gap-2 px-4 text-center">
            <p className="text-xs text-muted">
              {timeline.keptCompleted === undefined
                ? 'This chart reads every completed invocation this server keeps.'
                : `This chart reads all ${formatNumber(timeline.keptCompleted, true)} completed invocations this server keeps.`}
            </p>
            <Button size="xs" variant="secondary" onClick={timeline.load}>
              Load chart
            </Button>
          </div>
        ) : timeline.isLoading ? (
          <Skeleton shape="block" className="m-1 h-44 w-auto" />
        ) : isEmpty ? (
          <p className="flex flex-auto items-center justify-center px-4 text-xs text-muted">
            No invocations completed in the {range.contextLabel.toLowerCase()}.
          </p>
        ) : (
          <>
            <div
              role="group"
              aria-label="Outcomes in the chart"
              className="flex flex-wrap items-center justify-end gap-0.5"
            >
              {COMPLETED_TIMELINE_OUTCOMES.map((outcome) => {
                const isHidden = hiddenOutcomes.includes(outcome);
                return (
                  <Button
                    key={outcome}
                    variant="ghost"
                    size="xs"
                    aria-pressed={!isHidden}
                    className={legendItemStyles({ isHidden })}
                    onClick={() => toggleOutcome(outcome)}
                  >
                    <span
                      aria-hidden
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={getLegendDotStyle(outcome, isHidden)}
                    />
                    {STATUS_LABELS[outcome] ?? outcome}
                  </Button>
                );
              })}
            </div>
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
                    liveIndex={rows.length - 1}
                    onSelect={({ data }) =>
                      navigate(
                        toCompletedInvocationsBucketHref(baseUrl, {
                          start: new Date(data.start),
                          end: new Date(data.end),
                          outcome: bucketOutcome,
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
    </Card>
  );
}
