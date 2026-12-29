import {
  type FilterItem,
  getInvocationStatusesForStage,
  INVOCATION_STATUS_DEFINITIONS,
  INVOCATION_SUMMARY_STAGES,
} from '@restate/data-access-admin-api-spec';
import type { InvocationStatus } from '../../../invocationStatuses.js';
import { usesInvocationStageColumns } from '../../../uiFeatures.js';
import { quoteSqlString, type QueryContext } from '../../shared.js';
import {
  sqlStringList,
  type InvocationFilterV2,
  type ResolvedInvocationModeV2,
} from '../shared.js';
import { resolveInvocationStatusSelection } from '../list/createVqueueListQueryPlan.js';
import {
  invocationStatusClauses,
  invocationStatusFilterClauses,
  invocationStatusPredicate,
  invocationStatusPredicateColumns,
  terminalStatusClause,
} from '../list/invocationStatusFilters.js';
import {
  invocationStatusSampleColumns,
  needsInvocationStateJoin,
} from '../list/invocationStatusPlan.js';
import {
  LIVE_BUCKETS,
  STAGE_LABELS,
  TERMINAL_BUCKETS,
} from './queryInvocationSummaryFromVqueues.js';
import type {
  InvocationStageSummaryBucket,
  InvocationStatusSummaryBucket,
  InvocationSummaryQueryResult,
} from './types.js';

type SummaryRow = {
  service_name?: string;
  bucket?: string;
  count?: number | string;
};

type CountRow = {
  count?: number | string;
};

type StatusDefinition = Omit<InvocationStatusSummaryBucket, 'count'>;

const STATUS_STAGES = new Map(
  INVOCATION_STATUS_DEFINITIONS.map(({ key, stage }) => [key, stage]),
);

const STATUS_DEFINITIONS = Object.fromEntries(
  INVOCATION_STATUS_DEFINITIONS.map(({ key, label }) => [
    key,
    { key, label, statuses: [key] },
  ]),
) as Record<InvocationStatus, StatusDefinition>;

const COARSE_STATUS_DEFINITIONS: StatusDefinition[] = [
  ...(['scheduled', 'new'] as const).map(
    (status) => STATUS_DEFINITIONS[status],
  ),
  {
    key: 'ready-yielded-backing-off',
    label: 'Ready, yielded or backing off',
    statuses: ['ready', 'yielded', 'backing-off'],
  },
  ...(
    [
      'running',
      'suspended',
      'paused',
      'succeeded',
      'failed',
      'cancelled',
      'killed',
    ] as const
  ).map((status) => STATUS_DEFINITIONS[status]),
];

const EFFECTIVE_STATUS_DEFINITIONS: StatusDefinition[] = [
  ...LIVE_BUCKETS,
  ...TERMINAL_BUCKETS,
];

function statusExpression(statusAlias: string, stateAlias: string) {
  return `CASE
          WHEN ${statusAlias}.status = 'inboxed' THEN 'new'
          WHEN ${statusAlias}.status = 'invoked' AND ${stateAlias}.in_flight IS TRUE THEN 'running'
          WHEN ${statusAlias}.status = 'invoked' THEN 'ready-yielded-backing-off'
          WHEN ${statusAlias}.status = 'completed' AND ${statusAlias}.completion_result = 'success' THEN 'succeeded'
          WHEN ${terminalStatusClause('killed', statusAlias)} THEN 'killed'
          WHEN ${terminalStatusClause('cancelled', statusAlias)} THEN 'cancelled'
          WHEN ${statusAlias}.status = 'completed' THEN 'failed'
          ELSE ${statusAlias}.status
        END`;
}

function stagePredicate(
  stage: string,
  statusAlias: string,
  stateAlias: string,
) {
  switch (stage) {
    case 'inbox':
      return `(${statusAlias}.status IN ('inboxed', 'scheduled') OR (${statusAlias}.status = 'invoked' AND ${stateAlias}.in_flight IS NOT TRUE))`;
    case 'running':
      return `(${statusAlias}.status = 'invoked' AND ${stateAlias}.in_flight IS TRUE)`;
    case 'finished':
      return `${statusAlias}.status = 'completed'`;
    default:
      return `${statusAlias}.status = ${quoteSqlString(stage)}`;
  }
}

function stageValues(filter: FilterItem) {
  return filter.type === 'STRING_LIST'
    ? filter.value
    : filter.type === 'STRING' && filter.value !== undefined
      ? [filter.value]
      : [];
}

function isNegative(filter: FilterItem) {
  return filter.operation === 'NOT_EQUALS' || filter.operation === 'NOT_IN';
}

function stageFilterClause(
  filter: FilterItem,
  statusAlias: string,
  stateAlias: string,
) {
  const predicates = stageValues(filter).map((stage) =>
    stagePredicate(stage, statusAlias, stateAlias),
  );
  const matches = predicates.length ? `(${predicates.join(' OR ')})` : 'FALSE';
  return isNegative(filter) ? `${matches} IS NOT TRUE` : matches;
}

function stageColumnFilterClause(filter: FilterItem, alias: string) {
  const stages = stageValues(filter);
  const matches = stages.length
    ? `${alias}.stage IN (${sqlStringList(stages)})`
    : 'FALSE';
  return isNegative(filter) ? `(${matches}) IS NOT TRUE` : matches;
}

function needsStateJoinForStages(filters: InvocationFilterV2[]) {
  return filters.some(
    (filter) =>
      filter.field === 'stage' &&
      stageValues(filter as FilterItem).some(
        (stage) => stage === 'inbox' || stage === 'running',
      ),
  );
}

function selectedStatuses(filters: InvocationFilterV2[]) {
  const selection = resolveInvocationStatusSelection(filters);
  return selection.type === 'selected' ? [...selection.statuses] : undefined;
}

function stageFilters(filters: InvocationFilterV2[]) {
  return filters.filter(({ field }) => field === 'stage') as FilterItem[];
}

function summaryFilterClauses(
  context: QueryContext,
  filters: InvocationFilterV2[],
  statusAlias: string,
  stateAlias: string,
) {
  if (usesInvocationStageColumns(context)) {
    const statuses = selectedStatuses(filters);
    return [
      ...(statuses
        ? [invocationStatusPredicate(statuses, statusAlias, context.features)]
        : []),
      ...invocationStatusFilterClauses(filters, statusAlias, context.features),
      ...stageFilters(filters).map((filter) =>
        stageColumnFilterClause(filter, statusAlias),
      ),
    ];
  }
  return [
    ...invocationStatusClauses(
      filters.filter(({ field }) => field !== 'stage'),
      statusAlias,
      stateAlias,
    ),
    ...stageFilters(filters).map((filter) =>
      stageFilterClause(filter, statusAlias, stateAlias),
    ),
  ];
}

function sampleColumns(
  context: QueryContext,
  filters: InvocationFilterV2[],
  columns: string[],
) {
  if (!usesInvocationStageColumns(context)) {
    return invocationStatusSampleColumns(filters, undefined, columns);
  }
  return invocationStatusSampleColumns(
    filters.filter(({ field }) => field !== 'status'),
    undefined,
    [
      ...columns,
      ...invocationStatusPredicateColumns(
        selectedStatuses(filters) ?? [],
        context.features,
      ),
      ...(stageFilters(filters).length ? ['stage'] : []),
    ],
    context.features,
  );
}

function stageBuckets(
  definitions: StatusDefinition[],
  statusCounts: Map<string, number>,
  isPartial: boolean,
): InvocationStageSummaryBucket[] {
  return INVOCATION_SUMMARY_STAGES.map((stage) => {
    const stageDefinitions = definitions.filter(
      ({ statuses }) =>
        statuses[0] !== undefined && STATUS_STAGES.get(statuses[0]) === stage,
    );
    return {
      key: stage,
      label: STAGE_LABELS[stage],
      statuses: getInvocationStatusesForStage(stage),
      count: stageDefinitions.reduce(
        (total, { key }) => total + (statusCounts.get(key) ?? 0),
        0,
      ),
      breakdownIsPartial: isPartial && stageDefinitions.length > 1,
      breakdownCoverage: stageDefinitions.every(
        ({ statuses }) => statuses.length === 1,
      )
        ? 'full'
        : 'coarse',
      breakdownCanRefine: false,
    };
  });
}

export async function queryInvocationCountFromInvocationStatusAndState(
  context: QueryContext,
  filters: InvocationFilterV2[],
  mode: ResolvedInvocationModeV2,
) {
  const statusAlias = mode.type === 'sampled' ? 'sampled_invocations' : 'ss';
  const clauses = summaryFilterClauses(context, filters, statusAlias, 'sis');
  const where = clauses.length
    ? `\n      WHERE ${clauses.join('\n        AND ')}`
    : '';
  const source =
    mode.type === 'sampled'
      ? `(\n        SELECT\n          ${sampleColumns(context, filters, usesInvocationStageColumns(context) ? ['id'] : ['id', 'status'])}\n        FROM sys_invocation_status\n        LIMIT ${mode.sampleSize}\n      ) sampled_invocations`
      : 'sys_invocation_status ss';
  const stateJoin =
    !usesInvocationStageColumns(context) &&
    (needsInvocationStateJoin(filters) || needsStateJoinForStages(filters))
      ? `\n      LEFT JOIN sys_invocation_state sis ON sis.id = ${statusAlias}.id`
      : '';
  const { rows } = (await context.query(
    `
      SELECT
        COUNT(1) AS count
      FROM ${source}${stateJoin}${where}
    `.trim(),
    'invocations-v2/count-from-status-and-state',
  )) as { rows: CountRow[] };
  return {
    count: Number(rows[0]?.count ?? 0),
    isPartial: mode.type === 'sampled',
  };
}

function effectiveStatusSummaryQuery(
  context: QueryContext,
  filters: InvocationFilterV2[],
  mode: ResolvedInvocationModeV2,
) {
  const alias = mode.type === 'sampled' ? 'sampled_invocations' : 'ss';
  const clauses = summaryFilterClauses(context, filters, alias, 'sis');
  const where = clauses.length
    ? `\n      WHERE ${clauses.join('\n        AND ')}`
    : '';
  const source =
    mode.type === 'sampled'
      ? `(\n        SELECT\n          ${sampleColumns(context, filters, ['target_service_name', 'effective_status'])}\n        FROM sys_invocation_status\n        LIMIT ${mode.sampleSize}\n      ) sampled_invocations`
      : 'sys_invocation_status ss';
  return `
      SELECT
        ${alias}.target_service_name AS service_name,
        ${alias}.effective_status AS bucket,
        COUNT(1) AS count
      FROM ${source}${where}
      GROUP BY
        ${alias}.target_service_name,
        ${alias}.effective_status
    `.trim();
}

function coarseStatusSummaryQuery(
  context: QueryContext,
  filters: InvocationFilterV2[],
  mode: ResolvedInvocationModeV2,
) {
  if (mode.type === 'sampled') {
    const clauses = summaryFilterClauses(
      context,
      filters,
      'sampled_invocations',
      'sis',
    );
    const where = clauses.length
      ? `\n        WHERE ${clauses.join('\n          AND ')}`
      : '';
    const status = statusExpression('sampled_invocations', 'sis');
    return `
      SELECT
        sampled_invocations.target_service_name AS service_name,
        ${status} AS bucket,
        COUNT(1) AS count
      FROM (
        SELECT
          ${sampleColumns(context, filters, ['id', 'target_service_name', 'status', 'completion_result', 'completion_failure'])}
        FROM sys_invocation_status
        LIMIT ${mode.sampleSize}
      ) sampled_invocations
      LEFT JOIN sys_invocation_state sis ON sis.id = sampled_invocations.id${where}
      GROUP BY
        sampled_invocations.target_service_name,
        ${status}
    `.trim();
  }
  const clauses = summaryFilterClauses(context, filters, 'ss', 'sis');
  const where = clauses.length
    ? `\n      WHERE ${clauses.join('\n        AND ')}`
    : '';
  const status = statusExpression('ss', 'sis');
  return `
      SELECT
        ss.target_service_name AS service_name,
        ${status} AS bucket,
        COUNT(1) AS count
      FROM sys_invocation_status ss
      LEFT JOIN sys_invocation_state sis ON sis.id = ss.id${where}
      GROUP BY
        ss.target_service_name,
        ${status}
    `.trim();
}

/**
 * Returns filtered status and per-service summary buckets from invocation status.
 * With the stage columns, each effective status is its own bucket. Older servers
 * join invocation state to separate invoker-owned running attempts from the
 * remaining ready, yielded, or backing-off rows.
 */
export async function queryInvocationSummaryFromInvocationStatusAndState(
  context: QueryContext,
  filters: InvocationFilterV2[],
  mode: ResolvedInvocationModeV2,
): Promise<InvocationSummaryQueryResult> {
  const usesEffectiveStatus = usesInvocationStageColumns(context);
  const definitions = usesEffectiveStatus
    ? EFFECTIVE_STATUS_DEFINITIONS
    : COARSE_STATUS_DEFINITIONS;
  const { rows } = (await context.query(
    usesEffectiveStatus
      ? effectiveStatusSummaryQuery(context, filters, mode)
      : coarseStatusSummaryQuery(context, filters, mode),
    'invocations-v2/summary-from-status-and-state',
  )) as { rows: SummaryRow[] };

  const statusCounts = new Map<string, number>();
  const serviceCounts = new Map<string, number>();
  const serviceStatusCounts = new Map<string, Map<string, number>>();
  let scannedCount = 0;
  for (const row of rows) {
    const count = Number(row.count ?? 0);
    scannedCount += count;
    if (row.bucket) {
      statusCounts.set(row.bucket, (statusCounts.get(row.bucket) ?? 0) + count);
    }
    if (row.service_name) {
      serviceCounts.set(
        row.service_name,
        (serviceCounts.get(row.service_name) ?? 0) + count,
      );
      if (row.bucket) {
        const counts =
          serviceStatusCounts.get(row.service_name) ??
          new Map<string, number>();
        counts.set(row.bucket, (counts.get(row.bucket) ?? 0) + count);
        serviceStatusCounts.set(row.service_name, counts);
      }
    }
  }
  const isPartial =
    mode.type === 'sampled' &&
    (filters.length > 0 || scannedCount >= mode.sampleSize);

  return {
    stageBuckets: stageBuckets(definitions, statusCounts, isPartial),
    stageCountsArePartial: isPartial,
    statusBuckets: definitions.map((definition) => ({
      ...definition,
      count: statusCounts.get(definition.key) ?? 0,
    })),
    serviceBuckets: [...serviceCounts]
      .map(([service, count]) => ({
        service,
        count,
        statusBuckets: definitions.map((definition) => ({
          ...definition,
          count: serviceStatusCounts.get(service)?.get(definition.key) ?? 0,
        })),
      }))
      .sort((left, right) =>
        right.count !== left.count
          ? right.count - left.count
          : left.service.localeCompare(right.service),
      ),
    isPartial,
  };
}
