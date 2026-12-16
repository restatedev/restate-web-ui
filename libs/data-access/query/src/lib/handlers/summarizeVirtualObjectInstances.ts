import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from './shared.js';
import {
  getWaitingLockHolders,
  instancesWithStatusQuery,
  parseVirtualObjectPopulation,
  STATUS_BY_RANK,
  type VirtualObjectInstancesPopulation,
} from './virtualObjectInstances.js';

type Counts =
  components['schemas']['VirtualObjectInstancesSummaryResponse']['byStatus'];

export async function summarizeVirtualObjectInstances(
  this: QueryContext,
  args: VirtualObjectInstancesPopulation,
) {
  const { population, error } = parseVirtualObjectPopulation(args);
  if (error) {
    return new Response(error, { status: 400 });
  }
  const byStatus: Counts = {
    running: 0,
    'backing-off': 0,
    paused: 0,
    suspended: 0,
    queued: 0,
    idle: 0,
  };
  if (population.services.length === 0) {
    return Response.json({ byStatus, truncated: false });
  }

  const waitingLockHolders = await getWaitingLockHolders(this, population);
  const { rows } = await this.query(
    `SELECT status_rank, COUNT(*) AS num_instances
    FROM (
    ${instancesWithStatusQuery(population, waitingLockHolders)}
    )
    GROUP BY status_rank`,
    'virtual-objects/instances-by-status',
  );
  for (const { status_rank, num_instances } of rows) {
    const status = STATUS_BY_RANK[Number(status_rank)];
    if (status) byStatus[status] = Number(num_instances);
  }
  return Response.json({ byStatus, truncated: waitingLockHolders.truncated });
}
