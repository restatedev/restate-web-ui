import { useMemo, useRef } from 'react';
import { getInvocationStatusFromVqueue } from '@restate/data-access-admin-api-spec';
import { useRestateContext } from '@restate/features-restate-context';
import {
  buildInFlightSegments,
  ChartContextValue,
  StatusLegend,
} from '@restate/features-status-chart';
import { toInFlightPlusScheduledInvocationsHref } from '@restate/util-invocation-links';
import { createCompletionChartModel } from '../completionChartModel';
import { EngineCore } from '../EngineCluster';
import {
  FlowConnectors,
  HeroGauge,
  useFlowConnectors,
} from '../OverviewGauges';
import { useRestateServerStatus } from '../useRestateServerStatus';
import type { Stat } from './triageModel';

function chartData(stats: Stat[], baseUrl: string, partial: boolean) {
  const stages = new Map<string, number>();
  const statuses = new Map<string, number>();
  for (const row of stats) {
    const n = Number(row.num_entries);
    const name = getInvocationStatusFromVqueue(row) ?? row.status;
    stages.set(row.stage, (stages.get(row.stage) ?? 0) + n);
    statuses.set(name, (statuses.get(name) ?? 0) + n);
  }
  const byStatus = Array.from(statuses, ([name, count]) => ({ name, count }));
  const byStage = Array.from(stages, ([name, count]) => ({ name, count }));
  const unfinished = buildInFlightSegments(byStatus, baseUrl).filter(
    (s) =>
      s.count > 0 ||
      ['paused', 'backing-off', 'scheduled', 'running'].includes(s.name),
  );
  const completed = createCompletionChartModel({
    byStage,
    byStatus,
    isSampled: false,
    isPartial: partial,
    useSummaryTotals: true,
    baseUrl,
    linkParams: new URLSearchParams(),
  });
  return { unfinished, completed };
}

export function TriageHero({
  stats,
  open,
  partial,
  isLoading,
  isError,
  onRefresh,
}: {
  stats: Stat[];
  open: number;
  partial: boolean;
  isLoading: boolean;
  isError: boolean;
  onRefresh: () => void;
}) {
  const { baseUrl, status } = useRestateContext();
  const { unfinished, completed } = useMemo(
    () => chartData(stats, baseUrl, partial),
    [stats, baseUrl, partial],
  );
  const serverStatus = useRestateServerStatus({
    isHealthy: status === 'HEALTHY',
    isError,
    isActive: open > 0,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const gaugeRef = useRef<HTMLDivElement>(null);
  const logsRef = useRef<HTMLDivElement>(null);
  const serverRef = useRef<HTMLDivElement>(null);
  const flow = useFlowConnectors(
    containerRef,
    gaugeRef,
    serverRef,
    logsRef,
    !isLoading && open + completed.total > 0,
  );
  return (
    <div
      ref={containerRef}
      className="relative grid w-full grid-cols-[auto_auto] items-center justify-center justify-items-center gap-x-2 pt-12 @min-[26rem]/hero:grid-cols-[auto_auto_auto] @min-[40rem]/hero:gap-x-5 @min-[40rem]/hero:pt-6 @min-[54rem]/hero:grid-cols-[minmax(0,1fr)_auto_auto_auto_minmax(0,1fr)] @min-[54rem]/hero:gap-x-3 @min-[54rem]/hero:px-3 @min-[64rem]/hero:gap-x-5 @min-[64rem]/hero:pt-10"
    >
      <FlowConnectors {...flow} />
      <div className="hidden min-w-0 justify-self-end @min-[54rem]/hero:block">
        <StatusLegend
          items={unfinished}
          isLoading={isLoading}
          isError={isError}
          orientation="vertical"
          className="min-w-0 justify-items-end"
        />
      </div>
      <HeroGauge
        ref={gaugeRef}
        compact
        segments={unfinished}
        count={open}
        label="Unfinished"
        href={toInFlightPlusScheduledInvocationsHref(baseUrl)}
        isLoading={isLoading}
        isError={isError}
        eyebrow={
          <ChartContextValue>
            {partial ? 'Partial' : 'Overall'}
          </ChartContextValue>
        }
      />
      <EngineCore
        className="z-30 hidden @min-[26rem]/hero:flex @min-[40rem]/hero:mx-6 @min-[64rem]/hero:mx-10"
        serverRef={serverRef}
        status={serverStatus}
        onPress={onRefresh}
        aria-label="Refresh overview"
      />
      <HeroGauge
        ref={logsRef}
        compact
        segments={completed.segments}
        count={completed.total}
        valueLabel={partial ? undefined : completed.successRateLabel}
        label={partial ? 'Completed' : completed.label}
        sublabel={completed.sublabel}
        href={completed.href}
        isLoading={isLoading}
        isError={isError}
        eyebrow={
          <ChartContextValue>
            {partial ? 'Partial' : 'Retained'}
          </ChartContextValue>
        }
      />
      <div className="hidden min-w-0 justify-self-start @min-[54rem]/hero:block">
        <StatusLegend
          items={completed.segments}
          isLoading={isLoading}
          isError={isError}
          orientation="vertical"
          className="min-w-0 place-items-start"
        />
      </div>
      <div className="col-span-full mt-2 max-w-full @min-[54rem]/hero:hidden">
        <StatusLegend
          items={[...unfinished, ...completed.segments].filter(
            (s) => s.count > 0,
          )}
          isLoading={isLoading}
          isError={isError}
          compact
        />
      </div>
    </div>
  );
}
