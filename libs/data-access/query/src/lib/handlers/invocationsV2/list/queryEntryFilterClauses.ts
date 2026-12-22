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
import { vqueueFilterClauses } from './vqueueFilters.js';

const FIRST_ATTEMPT_LIMIT = 5_000;

type IdRows = { rows: Array<{ entry_id: string }> };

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

async function queryFirstAttemptIds(
  context: QueryContext,
  deployment: InvocationFilterV2,
) {
  const { rows } = (await context.query(
    `
      SELECT v.entry_id
      FROM sys_vqueues v
      WHERE v.stage = 'running'
        AND v.deployment IS NULL
      LIMIT ${FIRST_ATTEMPT_LIMIT + 1}
    `.trim(),
    'invocations-v2/first-attempt-entries',
  )) as IdRows;
  if (rows.length > FIRST_ATTEMPT_LIMIT) return undefined;
  const matches = (await Promise.all(
    chunkIds(rows.map(({ entry_id }) => entry_id)).map((ids) =>
      context.query(
        `
      SELECT v.entry_id
      FROM sys_vqueue_entry_status v
      WHERE ${[`v.entry_id IN (${sqlStringList(ids)})`, ...vqueueFilterClauses([deployment], 'sys_vqueue_entry_status', 'v')].join('\n        AND ')}
    `.trim(),
        'invocations-v2/first-attempt-deployments',
      ),
    ),
  )) as IdRows[];
  return matches.flatMap((match) => match.rows.map(({ entry_id }) => entry_id));
}

export async function queryEntryFilterClauses(
  context: QueryContext,
  mode: ResolvedInvocationModeV2,
  filters: InvocationFilterV2[],
  statuses: readonly InvocationStatusV2[] | undefined,
  features?: ReadonlySet<string>,
) {
  const clausesOn = (entries: VqueueEntriesTable, ids: string[] = []) => ({
    entries,
    clauses: filters.flatMap((filter) =>
      vqueueFilterClauses([filter], entries.table, 'v', features).map(
        (clause) =>
          ids.length > 0 && filter.field === 'deployment'
            ? `(${clause} OR (v.deployment IS NULL AND v.entry_id IN (${sqlStringList(ids)})))`
            : clause,
      ),
    ),
    requiredColumns: ids.length > 0 ? ['entry_id'] : [],
  });

  const entries = vqueueEntriesTable(context.features);
  const deployments = filters.filter(({ field }) => field === 'deployment');
  const [deployment] = deployments;
  if (
    entries.table !== 'sys_vqueues' ||
    !deployment ||
    !readsRunningStage(statuses)
  ) {
    return clausesOn(entries);
  }
  const canLookUp =
    mode.type === 'sampled' &&
    deployments.length === 1 &&
    (deployment.operation === 'IN' || deployment.operation === 'EQUALS');
  const ids = canLookUp
    ? await queryFirstAttemptIds(context, deployment)
    : undefined;
  return ids ? clausesOn(entries, ids) : clausesOn(VQUEUE_ENTRY_STATUS);
}
