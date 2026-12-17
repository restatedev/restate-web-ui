import type { components } from '@restate/data-access-admin-api-spec';
import type { QueryContext } from './shared.js';
import {
  identityFromLockName,
  parseVirtualObjectPopulation,
  pastRetentionObjectsQuery,
} from './virtualObjectInstances.js';

export type ListPastRetentionObjectsArgs =
  components['schemas']['ListPastRetentionObjectsRequest'];

const PAGE_SIZE = 250;

export async function listPastRetentionObjects(
  this: QueryContext,
  args: ListPastRetentionObjectsArgs,
) {
  const { population, error } = parseVirtualObjectPopulation(args);
  if (error) {
    return new Response(error, { status: 400 });
  }
  if (population.services.length === 0) {
    return Response.json({ objects: [] });
  }
  const { rows } = await this.query(
    `${pastRetentionObjectsQuery(population, args.cursor)}
    ORDER BY lock_name ASC, scope ASC NULLS FIRST
    LIMIT ${PAGE_SIZE + 1}`,
    'virtual-objects/past-retention',
  );
  const objects = rows.slice(0, PAGE_SIZE).map(identityFromLockName);
  return Response.json({
    objects,
    ...(rows.length > PAGE_SIZE ? { nextCursor: objects.at(-1) } : {}),
  });
}
