import type { QueryContext } from '../../shared.js';
import { vqueueEntriesTable } from '../../vqueue.js';
import {
  type InvocationFilterV2,
  type ResolvedInvocationModeV2,
  VQUEUE_SERVICE_QUEUE_LIMIT,
} from '../shared.js';
import { createVqueueListQueryPlan } from '../list/createVqueueListQueryPlan.js';
import { sourcePlansToExecute } from '../list/selectVqueueInvocationCandidates.js';
import type {
  ExecutableInvocationCandidateSourcePlan,
  SysInvocationStatusQueryPlan,
  SysVqueueMetaAndVqueuesQueryPlan,
  SysVqueuesQueryPlan,
} from '../list/types.js';
import {
  invocationStatusFilterClauses,
  invocationStatusPredicate,
  invocationStatusPredicateColumns,
} from '../list/invocationStatusFilters.js';
import { invocationStatusSampleColumns } from '../list/invocationStatusPlan.js';
import {
  invocationStatusSemiJoin,
  invocationStatusSemiJoinPartial,
  selectsOnlyLiveStatuses,
} from '../list/invocationStatusSemiJoin.js';
import {
  readModeOfSources,
  semiJoinReadMode,
} from '../list/semiJoinReadMode.js';
import {
  vqueueFilterClauses,
  vqueueMetadataPredicates,
  vqueueSampleColumns,
  vqueueSampleStagePin,
  vqueueStatusPredicates,
} from '../list/vqueueFilters.js';
import {
  vqueueMetaSemiJoin,
  vqueueMetaSemiJoinPartial,
} from '../list/vqueueMetaSemiJoin.js';
import { queryInvocationCountFromInvocationStatusAndState } from './queryInvocationSummaryFromInvocationStatusAndState.js';

type CountRow = {
  count?: number | string;
};

type InvocationCountResult = {
  count: number;
  isPartial: boolean;
  mode?: ResolvedInvocationModeV2;
};

type CountableSourcePlan = Exclude<
  ExecutableInvocationCandidateSourcePlan,
  { source: 'best_effort_sys_invocation_status' }
>;

async function queryCountFromSysVqueues(
  context: QueryContext,
  query: SysVqueuesQueryPlan,
  mode: ResolvedInvocationModeV2,
): Promise<InvocationCountResult> {
  const entries = vqueueEntriesTable(context.features);
  const onlyLive = selectsOnlyLiveStatuses(query.statuses);
  const semiJoin = invocationStatusSemiJoin(
    query.invocationStatusFilters,
    onlyLive,
    'v',
    '        ',
    context.features,
  );
  const readMode = semiJoinReadMode(context, mode, semiJoin);
  const clauses = [
    ...vqueueStatusPredicates(query.statuses, 'v'),
    ...vqueueFilterClauses(query.filters, entries.table, 'v', context.features),
    ...(semiJoin ? [semiJoin] : []),
  ];
  const source =
    readMode.type === 'sampled'
      ? `(\n        SELECT\n          ${vqueueSampleColumns(query.filters, query.statuses, undefined, { requiredColumns: semiJoin ? ['entry_id'] : [], features: context.features, table: entries.table }).join(',\n          ')}\n        FROM ${entries.table}${vqueueSampleStagePin(query.statuses, '        ')}\n        LIMIT ${readMode.sampleSize}\n      ) v`
      : `${entries.table} v`;
  const [{ rows }, partial] = await Promise.all([
    context.query(
      `
      SELECT
        COUNT(1) AS count
      FROM ${source}${clauses.length ? `\n      WHERE ${clauses.join('\n        AND ')}` : ''}
    `.trim(),
      'invocations-v2/count-from-vqueues',
    ) as Promise<{ rows: CountRow[] }>,
    readMode.type === 'sampled'
      ? undefined
      : invocationStatusSemiJoinPartial(
          context,
          query.invocationStatusFilters,
          onlyLive,
        ),
  ]);
  return {
    count: Number(rows[0]?.count ?? 0),
    isPartial: readMode.type === 'sampled' || Boolean(partial),
    mode: readMode,
  };
}

async function queryCountFromSysVqueueMetaAndSysVqueues(
  context: QueryContext,
  query: SysVqueueMetaAndVqueuesQueryPlan,
  mode: ResolvedInvocationModeV2,
): Promise<InvocationCountResult> {
  const queuePredicates = vqueueMetadataPredicates(
    query.filters,
    query.statuses,
    'vm',
  );
  const entries = vqueueEntriesTable(context.features);
  const queueId = `v.${entries.queueId}`;
  const unboundedSemiJoin = vqueueMetaSemiJoin(queueId, queuePredicates);
  const readMode = semiJoinReadMode(context, mode, unboundedSemiJoin);
  const boundsQueues = readMode.type !== mode.type;
  const semiJoin = boundsQueues
    ? vqueueMetaSemiJoin(queueId, queuePredicates, VQUEUE_SERVICE_QUEUE_LIMIT)
    : unboundedSemiJoin;
  const entryPredicates = [
    ...vqueueStatusPredicates(query.statuses, 'v'),
    ...vqueueFilterClauses(query.filters, entries.table, 'v'),
  ];
  const source =
    readMode.type === 'sampled'
      ? `(\n        SELECT\n          ${vqueueSampleColumns(query.filters, query.statuses, undefined, { requiredColumns: [entries.queueId], table: entries.table }).join(',\n          ')}\n        FROM ${entries.table}${vqueueSampleStagePin(query.statuses, '        ')}\n        LIMIT ${readMode.sampleSize}\n      ) v`
      : `${entries.table} v`;
  const [{ rows }, partial] = await Promise.all([
    context.query(
      `
      SELECT
        COUNT(1) AS count
      FROM ${source}
      WHERE ${semiJoin}${entryPredicates.map((predicate) => `\n        AND ${predicate}`).join('')}
    `.trim(),
      'invocations-v2/count-from-vqueue-meta',
    ) as Promise<{ rows: CountRow[] }>,
    boundsQueues
      ? vqueueMetaSemiJoinPartial(context, queuePredicates)
      : undefined,
  ]);
  return {
    count: Number(rows[0]?.count ?? 0),
    isPartial: readMode.type === 'sampled' || Boolean(partial),
    mode: readMode,
  };
}

function invocationStatusRequiredColumns(
  query: SysInvocationStatusQueryPlan,
  features: ReadonlySet<string>,
) {
  return [
    'id',
    ...invocationStatusPredicateColumns(query.statuses ?? [], features),
  ];
}

async function queryCountFromSysInvocationStatus(
  context: QueryContext,
  query: SysInvocationStatusQueryPlan,
  mode: ResolvedInvocationModeV2,
): Promise<InvocationCountResult> {
  const statusPredicate =
    query.statuses === undefined
      ? undefined
      : query.statuses.length === 0
        ? 'FALSE'
        : invocationStatusPredicate(query.statuses, 'ss', context.features);
  const clauses = [
    statusPredicate,
    ...invocationStatusFilterClauses(query.filters, 'ss', context.features),
  ].filter((clause): clause is string => Boolean(clause));
  const where = clauses.length
    ? `\n      WHERE ${clauses.join('\n        AND ')}`
    : '';
  const source =
    mode.type === 'sampled'
      ? `(\n        SELECT\n          ${invocationStatusSampleColumns(query.filters, undefined, invocationStatusRequiredColumns(query, context.features), context.features)}\n        FROM sys_invocation_status\n        LIMIT ${mode.sampleSize}\n      ) ss`
      : 'sys_invocation_status ss';
  const { rows } = (await context.query(
    `
      SELECT
        COUNT(1) AS count
      FROM ${source}${where}
    `.trim(),
    'invocations-v2/count-from-status-planned',
  )) as { rows: CountRow[] };
  return {
    count: Number(rows[0]?.count ?? 0),
    isPartial: mode.type === 'sampled',
  };
}

function queryCountFromSourcePlan(
  context: QueryContext,
  query: CountableSourcePlan,
  mode: ResolvedInvocationModeV2,
) {
  switch (query.source) {
    case 'sys_vqueues':
      return queryCountFromSysVqueues(context, query, mode);
    case 'sys_vqueue_meta_and_sys_vqueues':
      return queryCountFromSysVqueueMetaAndSysVqueues(context, query, mode);
    case 'sys_invocation_status':
      return queryCountFromSysInvocationStatus(context, query, mode);
  }
}

export async function queryInvocationCountV2(
  context: QueryContext,
  filters: InvocationFilterV2[],
  mode: ResolvedInvocationModeV2,
): Promise<InvocationCountResult | { error: string }> {
  if (filters.some(({ field }) => field === 'id')) {
    return queryInvocationCountFromInvocationStatusAndState(
      context,
      filters,
      mode,
    );
  }

  const queryPlan = createVqueueListQueryPlan(
    filters,
    undefined,
    context.features,
  );
  if (queryPlan.error) return { error: queryPlan.error };
  const selected = sourcePlansToExecute(queryPlan, undefined);
  if ('error' in selected) return selected;
  const countableSourcePlans = selected.sourcePlans.filter(
    (sourcePlan): sourcePlan is CountableSourcePlan =>
      sourcePlan.source !== 'best_effort_sys_invocation_status',
  );
  if (countableSourcePlans.length !== selected.sourcePlans.length) {
    return queryInvocationCountFromInvocationStatusAndState(
      context,
      filters,
      mode,
    );
  }

  const results = await Promise.all(
    countableSourcePlans.map((sourcePlan) =>
      queryCountFromSourcePlan(context, sourcePlan, mode),
    ),
  );
  return {
    count: results.reduce((total, result) => total + result.count, 0),
    isPartial: results.some(({ isPartial }) => isPartial),
    mode: readModeOfSources(
      mode,
      results.map((result) => result.mode),
    ),
  };
}
