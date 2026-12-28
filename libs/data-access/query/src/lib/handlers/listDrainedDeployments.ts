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

async function getWaitingInvocationTargets(context: QueryContext) {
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
  const invocationIds = rows
    .slice(0, MAX_WAITING_INVOCATIONS)
    .map(({ entry_id }) => entry_id as string);
  const targets = await Promise.all(
    chunkIds(invocationIds).map((ids) =>
      context.query(
        `SELECT DISTINCT affinity_deployment_id AS id
  FROM sys_invocation_status
  WHERE id IN (${ids.map(quoteSqlString).join(', ')})
    AND pinned_deployment_id IS NULL
    AND affinity_deployment_id IS NOT NULL`,
        'deployments/waiting-invocation-targets',
      ),
    ),
  );
  return {
    deploymentIds: new Set(
      targets.flatMap(({ rows }) => rows.map(({ id }) => id as string)),
    ),
    isComplete: rows.length <= MAX_WAITING_INVOCATIONS,
  };
}

export async function listDrainedDeployments(this: QueryContext) {
  const waiting = await getWaitingInvocationTargets(this);
  const [sql, id] = drainedDeploymentsQuery(this);
  const { rows } = await this.query(sql, id);

  return Response.json({
    deployment_ids: rows
      .map(({ id }) => id as string)
      .filter((id) => !waiting.deploymentIds.has(id)),
    includes_waiting_invocations: waiting.isComplete,
  });
}
