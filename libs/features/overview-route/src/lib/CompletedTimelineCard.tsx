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
import {
  DEFAULT_STYLE,
  STATUS_LABELS,
  STATUS_STYLE,
  StatusLegend,
  type ArcSegment,
} from '@restate/features-status-chart';
import { formatNumber } from '@restate/util-intl';
import {
  toCompletedInvocationsBucketHref,
  toInvocationsHref,
} from '@restate/util-invocation-links';
import { useOverviewContext } from './OverviewContext';
import { TimeRangeDropdown } from './TimeRangeToggle';
import { useCompletedTimeline } from './useCompletedTimeline';
import {
  COMPLETED_TIMELINE_OUTCOMES,
  COMPLETED_TIMELINE_RANGES,
  getCompletedTimelineAxis,
  type CompletedTimelineOutcome,
  type CompletedTimelineRow,
} from './completedTimeline';

function getOutcomeHref(
  baseUrl: string,
  outcome: CompletedTimelineOutcome,
  start: number,
  end: number,
  linkParams: URLSearchParams,
) {
  if (outcome === 'paused') {
    return toInvocationsHref(baseUrl, 'paused', { existingParams: linkParams });
  }
  return toCompletedInvocationsBucketHref(baseUrl, {
    start: new Date(start),
    end: new Date(end),
    outcome,
    existingParams: linkParams,
  });
}

export function CompletedTimelineCard({ className }: { className?: string }) {
  const { baseUrl, linkParams } = useOverviewContext();
  const navigate = useNavigate();
  const timeline = useCompletedTimeline();
  const range =
    COMPLETED_TIMELINE_RANGES.find(({ value }) => value === timeline.range) ??
    COMPLETED_TIMELINE_RANGES[1];
  const windowStart = timeline.window.starts[0] ?? timeline.window.end;
  const legendItems: ArcSegment[] = COMPLETED_TIMELINE_OUTCOMES.map(
    (outcome) => {
      const style = STATUS_STYLE[outcome] ?? DEFAULT_STYLE;
      return {
        name: outcome,
        label: STATUS_LABELS[outcome] ?? outcome,
        count: timeline.totals[outcome],
        fillLight: style.fillLight,
        stroke: style.stroke,
        href: getOutcomeHref(
          baseUrl,
          outcome,
          windowStart,
          timeline.window.end,
          linkParams,
        ),
      };
    },
  );
  const axis = getCompletedTimelineAxis(timeline.rows);
  const isEmpty =
    !timeline.isLoading &&
    !timeline.isError &&
    !timeline.needsLoad &&
    timeline.totals.total === 0;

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
      <div className="@container flex min-h-52 flex-col gap-1 px-2 pt-2 pb-1">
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
          <div className="flex flex-auto flex-col gap-1 @min-[34rem]:flex-row @min-[34rem]:items-center @min-[34rem]:gap-2">
            <StatusLegend
              items={legendItems}
              orientation="horizontal"
              className="mx-0 max-w-none justify-start @min-[34rem]:hidden"
            />
            <div className="h-44 min-w-0 flex-auto">
              <ResponsiveChart<CompletedTimelineRow> data={timeline.rows}>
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
                  series={COMPLETED_TIMELINE_OUTCOMES.map((outcome) => ({
                    dataKey: outcome,
                    label: STATUS_LABELS[outcome] ?? outcome,
                    color: (STATUS_STYLE[outcome] ?? DEFAULT_STYLE).fillLight,
                  }))}
                />
                {COMPLETED_TIMELINE_OUTCOMES.map((outcome) => {
                  const style = STATUS_STYLE[outcome] ?? DEFAULT_STYLE;
                  return (
                    <BarTimeSeries<CompletedTimelineRow>
                      key={outcome}
                      id={outcome}
                      name={STATUS_LABELS[outcome] ?? outcome}
                      dataKey={outcome}
                      stackStartKey={`${outcome}Start`}
                      startRangeKey="start"
                      endRangeKey="end"
                      color={style.stroke}
                      fillColor={style.fillLight}
                      liveIndex={timeline.rows.length - 1}
                      onSelect={({ data }) =>
                        navigate(
                          getOutcomeHref(
                            baseUrl,
                            outcome,
                            data.start,
                            data.end,
                            linkParams,
                          ),
                        )
                      }
                    />
                  );
                })}
              </ResponsiveChart>
            </div>
            <StatusLegend
              items={legendItems}
              orientation="vertical"
              className="hidden shrink-0 place-items-start @min-[34rem]:grid"
            />
          </div>
        )}
      </div>
    </Card>
  );
}
