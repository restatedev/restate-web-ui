import { INVOCATION_STATUS_DEFINITIONS } from '../../../invocationStatuses.js';
import { chunkIds, type QueryContext } from '../../shared.js';
import {
  VQUEUE_ENTRY_STATUS,
  vqueueEntriesTable,
  type VqueueEntriesTable,
} from '../../vqueue.js';
import {
  sqlStringList,
  type InvocationFilterV2,
  type InvocationStatusV2,
  type ResolvedInvocationModeV2,
} from '../shared.js';
import type { VqueueListPartialResult } from './types.js';
import { vqueueFilterClauses } from './vqueueFilters.js';

const FIRST_ATTEMPT_LIMIT = 5_000;

type EntryFilterClauses = {
  entries: VqueueEntriesTable;
  clauses: string[];
  requiredColumns: string[];
  partial?: VqueueListPartialResult;
};

function readsRunningStage(
  statuses: readonly InvocationStatusV2[] | undefined,
) {
  return (
    !statuses ||
    statuses.some(
      (status) =>
        INVOCATION_STATUS_DEFINITIONS[status].vqueue.stage === 'running',
    )
  );
}

function withoutNegation(
  filter: InvocationFilterV2,
): InvocationFilterV2 | undefined {
  if (filter.type === 'STRING_LIST' && filter.operation === 'NOT_IN') {
    return { ...filter, operation: 'IN' };
  }
  if (filter.type === 'STRING' && filter.operation === 'NOT_EQUALS') {
    return { ...filter, operation: 'EQUALS' };
  }
  if (filter.type === 'STRING' && filter.operation === 'NOT_CONTAINS') {
    return { ...filter, operation: 'CONTAINS' };
  }
  return undefined;
}

async function queryFirstAttemptIds(context: QueryContext) {
  const { rows } = (await context.query(
    `
      SELECT v.entry_id
      FROM sys_vqueues v
      WHERE v.stage = 'running'
        AND v.deployment IS NULL
      LIMIT ${FIRST_ATTEMPT_LIMIT + 1}
    `.trim(),
    'invocations-v2/first-attempt-entries',
  )) as { rows: Array<{ entry_id: string }> };
  return rows.map(({ entry_id }) => entry_id);
}

async function queryFirstAttemptIdsOnDeployment(
  context: QueryContext,
  ids: string[],
  filter: InvocationFilterV2,
) {
  const results = (await Promise.all(
    chunkIds(ids).map((chunk) =>
      context.query(
        `
      SELECT v.entry_id
      FROM sys_vqueue_entry_status v
      WHERE v.entry_id IN (${sqlStringList(chunk)})
        AND ${vqueueFilterClauses([filter], 'sys_vqueue_entry_status', 'v').join(' AND ')}
    `.trim(),
        'invocations-v2/first-attempt-deployments',
      ),
    ),
  )) as Array<{ rows: Array<{ entry_id: string }> }>;
  return results.flatMap(({ rows }) => rows.map(({ entry_id }) => entry_id));
}

export async function queryEntryFilterClauses(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
  filters: InvocationFilterV2[],
  statuses: readonly InvocationStatusV2[] | undefined,
  alias: string,
  features?: ReadonlySet<string>,
): Promise<EntryFilterClauses> {
  const entries = vqueueEntriesTable(context.features);
  const readFrom = (source: VqueueEntriesTable) => ({
    entries: source,
    clauses: vqueueFilterClauses(filters, source.table, alias, features),
    requiredColumns: [],
  });
  if (
    entries.table !== 'sys_vqueues' ||
    !filters.some(({ field }) => field === 'deployment') ||
    !readsRunningStage(statuses)
  ) {
    return readFrom(entries);
  }

  const firstAttemptIds = await queryFirstAttemptIds(context);
  const isCapped = firstAttemptIds.length > FIRST_ATTEMPT_LIMIT;
  if (isCapped && mode.type === 'exact') return readFrom(VQUEUE_ENTRY_STATUS);

  const ids = firstAttemptIds.slice(0, FIRST_ATTEMPT_LIMIT);
  const clauses = await Promise.all(
    filters.map(async (filter) => {
      const filterClauses = vqueueFilterClauses(
        [filter],
        entries.table,
        alias,
        features,
      );
      if (filter.field !== 'deployment' || filterClauses.length === 0) {
        return filterClauses;
      }
      const negated = withoutNegation(filter);
      const idsOnDeployment = await queryFirstAttemptIdsOnDeployment(
        context,
        ids,
        negated ?? filter,
      );
      if (idsOnDeployment.length === 0) return filterClauses;
      const idList = sqlStringList(idsOnDeployment);
      return negated
        ? [...filterClauses, `${alias}.entry_id NOT IN (${idList})`]
        : [
            `(${filterClauses.join(' AND ')} OR ${alias}.entry_id IN (${idList}))`,
          ];
    }),
  );
  return {
    entries,
    clauses: clauses.flat(),
    requiredColumns: ['entry_id'],
    ...(isCapped && {
      partial: {
        reason: 'candidate-limit',
        candidateLimit: FIRST_ATTEMPT_LIMIT,
      },
    }),
  };
}
