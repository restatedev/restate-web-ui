import type { QueryContext } from './shared.js';
import { usesServiceDeploymentTable, usesStatsTables } from '../uiFeatures.js';
import { DEPLOYMENT_STATS } from './indexes/index.js';
import { vqueueEntriesTable } from './vqueue.js';

const vqueueDrainedDeploymentsQuery = (
  table: string,
  routesTable: string,
) => `WITH active_deployments AS (
    SELECT deployment_id AS id
    FROM ${routesTable}
    WHERE deployment_id IS NOT NULL

    UNION

    SELECT deployment AS id
    FROM ${table}
    WHERE stage != 'finished'
      AND deployment IS NOT NULL
)
SELECT id
FROM sys_deployment

EXCEPT

SELECT id
FROM active_deployments`;

const statsDrainedDeploymentsQuery = (
  routesTable: string,
) => `WITH active_deployments AS (
    SELECT deployment_id AS id
    FROM ${routesTable}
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
  const routesTable = usesServiceDeploymentTable(context)
    ? 'sys_service_deployment'
    : 'sys_service';
  if (usesStatsTables(context)) {
    return [
      statsDrainedDeploymentsQuery(routesTable),
      'deployments/drained-from-stats',
    ] as const;
  }
  return [
    vqueueDrainedDeploymentsQuery(
      vqueueEntriesTable(context.features).table,
      routesTable,
    ),
    'deployments/drained',
  ] as const;
}

export async function listDrainedDeployments(this: QueryContext) {
  const [sql, id] = drainedDeploymentsQuery(this);
  const { rows } = await this.query(sql, id);

  return Response.json({
    deployment_ids: rows.map(({ id }) => id as string),
  });
}
