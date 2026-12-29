import { chunkIds, type QueryContext, quoteSqlString } from './shared.js';
import {
  usesInvocationAffinityColumns,
  usesStatsTables,
  usesVqueueAffinityColumn,
} from '../uiFeatures.js';
import { DEPLOYMENT_STATS } from './indexes/index.js';
import { vqueueEntriesTable } from './vqueue.js';

const MAX_WAITING_INVOCATIONS = 5_000;

const entriesDrainedDeploymentsQuery = (
  deployment: string,
) => `WITH active_deployments AS (
    SELECT deployment_id AS id
    FROM sys_service
    WHERE deployment_id IS NOT NULL

    UNION

    SELECT ${deployment} AS id
    FROM sys_vqueue_entry_status
    WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
      AND ${deployment} IS NOT NULL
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
  return [
    entriesDrainedDeploymentsQuery(
      usesVqueueAffinityColumn(context)
        ? 'COALESCE(deployment, affinity_deployment)'
        : 'deployment',
    ),
    'deployments/drained',
  ] as const;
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
    return new Set<string>();
  }
  const { rows } = await context.query(
    `SELECT entry_id
  FROM ${vqueueEntriesTable(context.features).table}
  WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
    AND deployment IS NULL${usesVqueueAffinityColumn(context) ? '\n    AND affinity_deployment IS NULL' : ''}
    AND entry_kind = 'invocation'
  LIMIT ${MAX_WAITING_INVOCATIONS + 1}`,
    'deployments/waiting-invocations',
  );
  if (checkAll && rows.length > MAX_WAITING_INVOCATIONS) {
    const targets = await queryWaitingInvocationTargets(
      context,
      "status != 'completed'",
      'deployments/all-waiting-invocation-targets',
    );
    return new Set(targets);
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
  return new Set(targets.flat());
}

export async function listDrainedDeployments(
  this: QueryContext,
  checkAllWaitingInvocations = false,
) {
  const awaitedDeploymentIds = await getWaitingInvocationTargets(
    this,
    checkAllWaitingInvocations,
  );
  const [sql, id] = drainedDeploymentsQuery(this);
  const { rows } = await this.query(sql, id);

  return Response.json({
    deployment_ids: rows
      .map(({ id }) => id as string)
      .filter((id) => !awaitedDeploymentIds.has(id)),
  });
}
