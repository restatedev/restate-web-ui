import { chunkIds, type QueryContext, quoteSqlString } from './shared.js';
import {
  usesInvocationAffinityColumns,
  usesStatsTables,
} from '../uiFeatures.js';
import { DEPLOYMENT_STATS } from './indexes/index.js';
import { vqueueEntriesTable } from './vqueue.js';

const MAX_WAITING_INVOCATIONS = 5_000;

const ENTRIES_DRAINED_DEPLOYMENTS_QUERY = `WITH active_deployments AS (
    SELECT deployment_id AS id
    FROM sys_service
    WHERE deployment_id IS NOT NULL

    UNION

    SELECT deployment AS id
    FROM sys_vqueue_entry_status
    WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
      AND deployment IS NOT NULL
)
SELECT id
FROM sys_deployment

EXCEPT

SELECT id
FROM active_deployments`;

const STATS_DRAINED_DEPLOYMENTS_QUERY = `WITH active_deployments AS (
    SELECT deployment_id AS id
    FROM sys_service
    WHERE deployment_id IS NOT NULL

    UNION

    SELECT deployment_id AS id
    FROM ${DEPLOYMENT_STATS.name}
    WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
)
SELECT id
FROM sys_deployment

EXCEPT

SELECT id
FROM active_deployments`;

function drainedDeploymentsQuery(context: QueryContext) {
  if (usesStatsTables(context)) {
    return [
      STATS_DRAINED_DEPLOYMENTS_QUERY,
      'deployments/drained-from-stats',
    ] as const;
  }
  return [ENTRIES_DRAINED_DEPLOYMENTS_QUERY, 'deployments/drained'] as const;
}

async function queryWaitingInvocationTargets(
  context: QueryContext,
  invocations: string,
  id:
    | 'deployments/waiting-invocation-targets'
    | 'deployments/all-waiting-invocation-targets',
) {
  const { rows } = await context.query(
    `SELECT DISTINCT affinity_deployment_id AS id
  FROM sys_invocation_status
  WHERE ${invocations}
    AND pinned_deployment_id IS NULL
    AND affinity_deployment_id IS NOT NULL`,
    id,
  );
  return rows.map(({ id }) => id as string);
}

async function getWaitingInvocationTargets(
  context: QueryContext,
  checkAll: boolean,
) {
  if (!usesInvocationAffinityColumns(context)) {
    return { deploymentIds: new Set<string>(), isComplete: false };
  }
  const { rows } = await context.query(
    `SELECT entry_id
  FROM ${vqueueEntriesTable(context.features).table}
  WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
    AND deployment IS NULL
    AND entry_kind = 'invocation'
  LIMIT ${MAX_WAITING_INVOCATIONS + 1}`,
    'deployments/waiting-invocations',
  );
  const hasMore = rows.length > MAX_WAITING_INVOCATIONS;
  if (hasMore && checkAll) {
    const targets = await queryWaitingInvocationTargets(
      context,
      "status != 'completed'",
      'deployments/all-waiting-invocation-targets',
    );
    return { deploymentIds: new Set(targets), isComplete: true };
  }
  const invocationIds = rows
    .slice(0, MAX_WAITING_INVOCATIONS)
    .map(({ entry_id }) => entry_id as string);
  const targets = await Promise.all(
    chunkIds(invocationIds).map((ids) =>
      queryWaitingInvocationTargets(
        context,
        `id IN (${ids.map(quoteSqlString).join(', ')})`,
        'deployments/waiting-invocation-targets',
      ),
    ),
  );
  return { deploymentIds: new Set(targets.flat()), isComplete: !hasMore };
}

export async function listDrainedDeployments(
  this: QueryContext,
  checkAllWaitingInvocations = false,
) {
  const waiting = await getWaitingInvocationTargets(
    this,
    checkAllWaitingInvocations,
  );
  const [sql, id] = drainedDeploymentsQuery(this);
  const { rows } = await this.query(sql, id);

  return Response.json({
    deployment_ids: rows
      .map(({ id }) => id as string)
      .filter((id) => !waiting.deploymentIds.has(id)),
    includes_waiting_invocations: waiting.isComplete,
  });
}
