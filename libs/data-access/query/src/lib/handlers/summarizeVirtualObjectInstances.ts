import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from './shared.js';
import {
  getBackingOffVqueueIds,
  instancesWithStatusQuery,
  parseVirtualObjectPopulation,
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
  if (population.services.length === 0 || population.objects?.length === 0) {
    return Response.json({ byStatus });
  }

  const { rows } = await this.query(
    `SELECT status, COUNT(*) AS num_instances
    FROM (
    ${instancesWithStatusQuery(population, await getBackingOffVqueueIds(this, population))}
    )
    GROUP BY status`,
    'virtual-objects/instances-by-status',
  );
  for (const { status, num_instances } of rows) {
    byStatus[status as keyof Counts] = Number(num_instances);
  }
  return Response.json({ byStatus });
}
