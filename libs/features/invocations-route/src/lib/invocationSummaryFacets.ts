import {
  INVOCATION_STATUS_DEFINITIONS,
  type components,
} from '@restate/data-access-admin-api-spec';
import { STATUS_ORDER } from '@restate/features-status-chart';
import { alignInvocationSummaryBreakdowns } from '@restate/data-access-admin-api-hooks';

type InvocationFilter = components['schemas']['InvocationV2FilterItem'];
type InvocationSummary = components['schemas']['SummaryInvocationsV2Response'];
type StageBucket = components['schemas']['InvocationStageSummaryBucketV2'];
type InboxStatusBreakdown =
  components['schemas']['InboxInvocationsStatusBreakdownV2Response'];

const statusOrder = new Map(
  STATUS_ORDER.map((status, index) => [status, index]),
);

function orderStatusBuckets<T extends { key: string }>(buckets: T[]) {
  return buckets.sort(
    (left, right) =>
      (statusOrder.get(left.key) ?? Number.MAX_SAFE_INTEGER) -
      (statusOrder.get(right.key) ?? Number.MAX_SAFE_INTEGER),
  );
}

function contextualStatusBuckets(
  summary: InvocationSummary | undefined,
  inboxBreakdown: InboxStatusBreakdown | undefined,
) {
  if (!summary) return [];
  if (!inboxBreakdown) return summary.statusBuckets;

  const inboxStatuses = new Set(
    summary.stageBuckets.find(({ key }) => key === 'inbox')?.statuses ?? [],
  );
  const definitions = new Map(
    INVOCATION_STATUS_DEFINITIONS.map((definition) => [
      definition.key,
      definition,
    ]),
  );
  return orderStatusBuckets([
    ...inboxBreakdown.byStatus.map(({ status, count }) => ({
      key: status,
      label: definitions.get(status)?.label ?? status,
      statuses: [status],
      count,
      isIncluded: true,
    })),
    ...summary.statusBuckets.filter((bucket) =>
      bucket.statuses.every((status) => !inboxStatuses.has(status)),
    ),
  ]);
}

function aggregateStageBuckets(
  stages: StageBucket[],
  services: InvocationSummary['serviceBuckets'],
  contextualStages: StageBucket[] | undefined,
): StageBucket[] {
  const contextual = new Map(
    contextualStages?.map((stage) => [stage.key, stage]),
  );
  return stages.map((stage) => {
    const stageStatuses = new Set(stage.statuses);
    const count = services.reduce(
      (serviceTotal, service) =>
        serviceTotal +
        service.statusBuckets.reduce(
          (bucketTotal, bucket) =>
            bucket.statuses.every((status) => stageStatuses.has(status))
              ? bucketTotal + bucket.count
              : bucketTotal,
          0,
        ),
      0,
    );
    const contextualStage = contextual.get(stage.key);
    return {
      ...stage,
      count,
      ...(contextualStage && {
        breakdownIsPartial: contextualStage.breakdownIsPartial,
        breakdownCoverage: contextualStage.breakdownCoverage,
        breakdownCanRefine: contextualStage.breakdownCanRefine,
      }),
    };
  });
}

export function summarizeIncludedServices(
  summary: InvocationSummary | undefined,
): InvocationSummary | undefined {
  if (!summary) return undefined;
  const included = summary.serviceBuckets.filter(
    ({ isIncluded }) => isIncluded,
  );
  if (included.some(({ statusBreakdown }) => !statusBreakdown))
    return undefined;
  const counts = new Map<string, number>();
  for (const { statusBreakdown = [] } of included) {
    for (const { key, count } of statusBreakdown) {
      counts.set(key, (counts.get(key) ?? 0) + count);
    }
  }
  return {
    ...summary,
    statusBuckets: summary.statusBuckets.map((bucket) => ({
      ...bucket,
      count: counts.get(bucket.key) ?? 0,
    })),
  };
}

const NO_STAGES: ReadonlySet<string> = new Set();

function getFullyCountedStages(
  stages: StageBucket[],
  statuses: Pick<StageBucket, 'statuses' | 'count'>[],
): ReadonlySet<string> {
  return new Set(
    stages
      .filter((stage) => {
        if (stage.breakdownCoverage === 'missing') return false;
        const sampled = statuses
          .filter((bucket) =>
            bucket.statuses.every((status) => stage.statuses.includes(status)),
          )
          .reduce((sum, bucket) => sum + bucket.count, 0);
        return sampled === stage.count;
      })
      .map((stage) => stage.key),
  );
}

export function getInvocationSummaryFacets(
  summary: InvocationSummary | undefined,
  filters: InvocationFilter[] | undefined,
  contextualSummary?: InvocationSummary,
  contextualInboxBreakdown?: InboxStatusBreakdown,
) {
  const populationByStage = summary?.stageBuckets ?? [];
  const populationByStatus = summary?.statusBuckets ?? [];
  const hasServiceFilter = Boolean(
    filters?.some(({ field }) => field === 'target_service_name'),
  );

  if (!summary || !hasServiceFilter) {
    return {
      byStage: populationByStage,
      byStatus: populationByStatus,
      populationByStage,
      populationByStatus,
      fullyCountedStages: NO_STAGES,
      hasServiceFilter: false,
    };
  }

  const services = summary.serviceBuckets.filter(
    ({ isIncluded }) => isIncluded,
  );
  const contextualStages = contextualSummary?.stageBuckets.map((stage) =>
    stage.key === 'inbox' && contextualInboxBreakdown
      ? {
          ...stage,
          breakdownIsPartial: contextualInboxBreakdown.isPartial,
          breakdownCoverage: 'full' as const,
          breakdownCanRefine: false,
        }
      : stage,
  );
  const stages = aggregateStageBuckets(
    populationByStage,
    services,
    contextualStages,
  );
  const statuses = contextualStatusBuckets(
    contextualSummary,
    contextualInboxBreakdown,
  );
  const aligned = alignInvocationSummaryBreakdowns(stages, statuses);
  return {
    byStage: aligned.stageBuckets,
    byStatus: aligned.statusBuckets,
    populationByStage,
    populationByStatus,
    fullyCountedStages: getFullyCountedStages(stages, statuses),
    hasServiceFilter: true,
  };
}
