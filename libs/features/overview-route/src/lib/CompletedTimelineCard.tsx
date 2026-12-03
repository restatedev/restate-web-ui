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
import { toCompletedInvocationsBucketHref } from '@restate/util-invocation-links';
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

const OUTCOME_COLORS: Record<CompletedTimelineOutcome, string> = {
  succeeded:
    'color-mix(in oklab, var(--background-color-success) 70%, var(--background-color-surface))',
  failed:
    'color-mix(in oklab, var(--background-color-danger) 85%, var(--background-color-surface))',
  cancelled: 'var(--background-color-neutral)',
  killed: 'var(--background-color-neutral-strong)',
};

export function CompletedTimelineCard({ className }: { className?: string }) {
  const { baseUrl, linkParams } = useOverviewContext();
  const navigate = useNavigate();
  const timeline = useCompletedTimeline();
  const range =
    COMPLETED_TIMELINE_RANGES.find(({ value }) => value === timeline.range) ??
    COMPLETED_TIMELINE_RANGES[1];
  const windowStart = timeline.window.starts[0] ?? timeline.window.end;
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
      <div className="flex min-h-52 flex-auto flex-col gap-1 px-2 pt-2 pb-1">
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
            <ul className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 px-1">
              {COMPLETED_TIMELINE_OUTCOMES.map((outcome) => (
                <li
                  key={outcome}
                  className="flex items-center gap-1.5 text-2xs text-tertiary"
                >
                  <span
                    aria-hidden
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: OUTCOME_COLORS[outcome] }}
                  />
                  {STATUS_LABELS[outcome] ?? outcome}
                </li>
              ))}
            </ul>
            <div className="min-h-44 min-w-0 flex-auto">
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
                    color: OUTCOME_COLORS[outcome],
                  }))}
                />
                {COMPLETED_TIMELINE_OUTCOMES.map((outcome) => (
                  <BarTimeSeries<CompletedTimelineRow>
                    key={outcome}
                    id={outcome}
                    name={STATUS_LABELS[outcome] ?? outcome}
                    variant="flat"
                    dataKey={outcome}
                    stackStartKey={`${outcome}Start`}
                    stackTotalKey="total"
                    startRangeKey="start"
                    endRangeKey="end"
                    color={OUTCOME_COLORS[outcome]}
                    liveIndex={timeline.rows.length - 1}
                    onSelect={({ data }) =>
                      navigate(
                        toCompletedInvocationsBucketHref(baseUrl, {
                          start: new Date(data.start),
                          end: new Date(data.end),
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
