import {
  getInvocationStatusesForStage,
  INVOCATION_SUMMARY_STAGES,
} from '@restate/data-access-admin-api-spec';
import type { QueryContext } from '../../shared.js';
import {
  getInvocationStatusFromVqueue,
  type InvocationStatus,
} from '../../../invocationStatuses.js';
import { usesVqueueTargetColumns } from '../../../uiFeatures.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import {
  sqlStringList,
  type InvocationFilterV2,
  type ResolvedInvocationModeV2,
} from '../shared.js';
import { isInvocationListFieldAvailableOnTable } from '../invocationListFields.js';
import { resolveInvocationStatusSelection } from '../list/createVqueueListQueryPlan.js';
import {
  invocationStatusSemiJoin,
  invocationStatusSemiJoinFilters,
  invocationStatusSemiJoinPartial,
} from '../list/invocationStatusSemiJoin.js';
import { queryEntryFilterClauses } from '../list/queryEntryFilterClauses.js';
import {
  invocationStatusSampleSize,
  semiJoinReadMode,
} from '../list/semiJoinReadMode.js';
import {
  vqueueSampleColumns,
  vqueueStagePredicate,
  vqueueStatusPredicates,
} from '../list/vqueueFilters.js';
import {
  LIVE_BUCKETS,
  SERVICE_STAGE_BUCKETS,
  STAGE_LABELS,
  TERMINAL_BUCKETS,
} from './queryInvocationSummaryFromVqueues.js';
import type { InvocationSummaryQueryResult } from './types.js';

type EntryCountRow = {
  stage?: string;
  status?: string;
  service_name?: string | null;
  count?: number | string;
};

const LIVE_STAGES = INVOCATION_SUMMARY_STAGES.filter(
  (stage) => stage !== 'finished',
);

const LIVE_INVOCATION_STATUSES = LIVE_STAGES.flatMap(
  getInvocationStatusesForStage,
);

function addCount<Key>(counts: Map<Key, number>, key: Key, count: number) {
  counts.set(key, (counts.get(key) ?? 0) + count);
}

export async function queryInvocationSummaryFromEntries(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
  filters: InvocationFilterV2[],
  view: 'all' | 'stages' | 'live-stages' | 'breakdowns',
): Promise<InvocationSummaryQueryResult> {
  const entries = vqueueEntriesTable(context.features);
  const stages =
    view === 'live-stages' ? LIVE_STAGES : INVOCATION_SUMMARY_STAGES;
  const selection = resolveInvocationStatusSelection(filters);
  const statuses =
    selection.type === 'selected' ? [...selection.statuses] : undefined;
  const groupsByService = usesVqueueTargetColumns(context);
  const stagePin = statuses
    ? vqueueStagePredicate(statuses, 'v')
    : view === 'live-stages'
      ? `v.stage IN (${sqlStringList(LIVE_STAGES)})`
      : undefined;
  const invocationStatusFilters = invocationStatusSemiJoinFilters(
    filters,
    filters.filter(
      (filter) =>
        filter.field !== 'status' &&
        !isInvocationListFieldAvailableOnTable(
          filter.field,
          entries.table,
          context.features,
        ),
    ),
  );
  const readStatuses =
    statuses ?? (view === 'live-stages' ? LIVE_INVOCATION_STATUSES : undefined);
  const semiJoin = invocationStatusSemiJoin(
    invocationStatusFilters,
    readStatuses,
    'v',
    '        ',
    invocationStatusSampleSize(context, mode),
  );
  const readMode = semiJoinReadMode(context, mode, semiJoin);
  const entryFilters = await queryEntryFilterClauses(
    context,
    filters,
    readStatuses,
    entries.table,
    'v',
    context.features,
  );
  const filterClauses = [
    ...entryFilters.clauses,
    ...(semiJoin ? [semiJoin] : []),
  ];
  const sampleColumns = vqueueSampleColumns(filters, statuses, undefined, {
    requiredColumns: [
      'stage',
      'status',
      ...(groupsByService ? ['target_service_name'] : []),
      ...(semiJoin ? ['entry_id'] : []),
      ...entryFilters.requiredColumns,
    ],
    features: context.features,
    table: entries.table,
  });
  const source =
    readMode.type === 'sampled'
      ? `(\n        SELECT ${sampleColumns.join(', ')}\n        FROM ${entries.table} v${stagePin ? `\n        WHERE ${stagePin}` : ''}\n        LIMIT ${readMode.sampleSize}\n      ) v`
      : `${entries.table} v`;
  const clauses = [
    ...(statuses
      ? vqueueStatusPredicates(statuses, 'v')
      : readMode.type === 'exact' && stagePin
        ? [stagePin]
        : []),
    ...filterClauses,
  ];
  const groupBy = [
    'v.stage',
    'v.status',
    ...(groupsByService ? ['v.target_service_name'] : []),
  ];

  const [{ rows }, partial] = await Promise.all([
    context.query(
      `
      SELECT
        v.stage,
        v.status,${groupsByService ? '\n        v.target_service_name AS service_name,' : ''}
        COUNT(1) AS count
      FROM ${source}${clauses.length ? `\n      WHERE ${clauses.join('\n        AND ')}` : ''}
      GROUP BY ${groupBy.join(', ')}
    `.trim(),
      'invocations-v2/summary-vqueue-entries',
    ) as Promise<{ rows: EntryCountRow[] }>,
    mode.type === 'sampled'
      ? undefined
      : invocationStatusSemiJoinPartial(
          context,
          invocationStatusFilters,
          readStatuses,
        ),
  ]);

  const stageCounts = new Map<string, number>();
  const statusCounts = new Map<InvocationStatus, number>();
  const serviceStageCounts = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const stage = row.stage;
    if (!stage || !stages.some((candidate) => candidate === stage)) continue;
    const count = Number(row.count ?? 0);
    addCount(stageCounts, stage, count);
    const status = getInvocationStatusFromVqueue({ stage, status: row.status });
    if (status) addCount(statusCounts, status, count);
    if (row.service_name) {
      const counts =
        serviceStageCounts.get(row.service_name) ?? new Map<string, number>();
      addCount(counts, stage, count);
      serviceStageCounts.set(row.service_name, counts);
    }
  }

  const countsArePartial =
    mode.type === 'sampled' || Boolean(partial ?? entryFilters.partial);
  const stageDefinitions = SERVICE_STAGE_BUCKETS.filter((definition) =>
    stages.some((stage) => stage === definition.key),
  );
  return {
    stageBuckets: stages.map((stage) => ({
      key: stage,
      label: STAGE_LABELS[stage],
      statuses: getInvocationStatusesForStage(stage),
      count: stageCounts.get(stage) ?? 0,
      breakdownIsPartial: countsArePartial,
      breakdownCoverage: 'full',
      breakdownCanRefine: false,
    })),
    stageCountsArePartial: countsArePartial,
    statusBuckets: [
      ...LIVE_BUCKETS,
      ...(view === 'live-stages' ? [] : TERMINAL_BUCKETS),
    ].map((definition) => ({
      ...definition,
      count: statusCounts.get(definition.key as InvocationStatus) ?? 0,
    })),
    serviceBuckets: [...serviceStageCounts]
      .map(([service, counts]) => {
        const statusBuckets = stageDefinitions.map((definition) => ({
          ...definition,
          count: counts.get(definition.key) ?? 0,
        }));
        return {
          service,
          count: statusBuckets.reduce(
            (total, bucket) => total + bucket.count,
            0,
          ),
          statusBuckets,
        };
      })
      .sort((left, right) =>
        right.count !== left.count
          ? right.count - left.count
          : left.service.localeCompare(right.service),
      ),
    isPartial: countsArePartial || !groupsByService,
  };
}
