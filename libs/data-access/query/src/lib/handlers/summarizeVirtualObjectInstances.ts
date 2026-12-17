import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from './shared.js';
import { stateFilterBit } from './stateFilters.js';
import {
  getWaitingLockHolders,
  instanceCountsQuery,
  parseVirtualObjectPopulation,
  STATUS_BY_RANK,
  type VirtualObjectInstancesPopulation,
} from './virtualObjectInstances.js';

type Summary = components['schemas']['VirtualObjectInstancesSummaryResponse'];
type Counts = NonNullable<Summary['byStatus']>;

// No table keeps these counts, so the query has to read every object. With more
// rows than this, the page goes without counts instead of scanning millions.
const MAX_COUNTED_ROWS = 100_000;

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
    return Response.json({ byStatus, truncated: false } satisfies Summary);
  }

  const waitingLockHolders = await getWaitingLockHolders(this, population);
  const { truncated } = waitingLockHolders;
  const { rows } = await this.query(
    instanceCountsQuery(population, waitingLockHolders, MAX_COUNTED_ROWS + 1),
    'virtual-objects/instances-by-status',
  );
  const numRows = rows.reduce((sum, row) => sum + Number(row.num_rows), 0);
  if (numRows > MAX_COUNTED_ROWS) {
    return Response.json({ truncated } satisfies Summary);
  }

  const everyFilter = population.stateConditions.reduce(
    (bits, _, index) => bits | stateFilterBit(index),
    0,
  );
  for (const { status_rank, sources, num_instances } of rows) {
    const status = STATUS_BY_RANK[Number(status_rank)];
    if (status && (Number(sources) & everyFilter) === everyFilter) {
      byStatus[status] += Number(num_instances);
    }
  }
  return Response.json({ byStatus, truncated } satisfies Summary);
}
