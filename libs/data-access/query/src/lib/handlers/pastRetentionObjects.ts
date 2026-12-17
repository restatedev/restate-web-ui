import type { QueryContext } from './shared.js';
import {
  identityFromLockName,
  lockNameOf,
  objectsWithStateQuery,
  pastRetentionObjectsQuery,
  retainedObjectsQuery,
  virtualObjectIdentityId,
  type VirtualObjectIdentity,
  type VirtualObjectPopulation,
} from './virtualObjectInstances.js';

const MAX_OBJECTS_BY_NAME = 1_000;
const BY_OBJECT = 'ORDER BY lock_name ASC, scope ASC NULLS FIRST';

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareObjects(a: VirtualObjectIdentity, b: VirtualObjectIdentity) {
  return (
    compare(lockNameOf(a), lockNameOf(b)) ||
    compare(a.scope ?? '', b.scope ?? '')
  );
}

/** Undefined when there are too many objects to look them up by name. */
export async function getObjectsWithState(
  context: QueryContext,
  population: VirtualObjectPopulation,
  cursor?: VirtualObjectIdentity,
) {
  const { rows } = await context.query(
    `${objectsWithStateQuery(population, { cursor })}
    LIMIT ${MAX_OBJECTS_BY_NAME + 1}`,
    'virtual-objects/objects-with-state',
  );
  return rows.length > MAX_OBJECTS_BY_NAME
    ? undefined
    : rows.map(identityFromLockName);
}

async function getRetainedObjects(
  context: QueryContext,
  objects: VirtualObjectIdentity[],
) {
  if (objects.length === 0) return [];
  const { rows } = await context.query(
    retainedObjectsQuery(objects),
    'virtual-objects/retained-objects',
  );
  return rows.map(identityFromLockName);
}

function without(
  objects: VirtualObjectIdentity[],
  excluded: VirtualObjectIdentity[],
) {
  const excludedIds = new Set(excluded.map(virtualObjectIdentityId));
  return objects.filter(
    (object) => !excludedIds.has(virtualObjectIdentityId(object)),
  );
}

/**
 * Lists up to `limit` objects that have state but no VQueue.
 *
 * Grouping every VQueue with every state entry is the slow way to find them. It
 * is only needed when many objects have state and the caller doesn't know which
 * ones have a VQueue.
 */
export async function getPastRetentionObjects(
  context: QueryContext,
  population: VirtualObjectPopulation,
  {
    cursor,
    limit,
    retained,
    objects,
  }: {
    cursor?: VirtualObjectIdentity;
    limit: number;
    /** Every object with a VQueue, when the caller has them all. */
    retained?: VirtualObjectIdentity[];
    /** Every object with state, when the caller has them all. */
    objects?: VirtualObjectIdentity[];
  },
) {
  if (objects) {
    return without(
      objects,
      retained ?? (await getRetainedObjects(context, objects)),
    )
      .sort(compareObjects)
      .slice(0, limit);
  }
  if (retained) {
    const { rows } = await context.query(
      `${objectsWithStateQuery(population, { cursor })}
    ${BY_OBJECT}
    LIMIT ${limit + retained.length}`,
      'virtual-objects/first-objects-with-state',
    );
    return without(rows.map(identityFromLockName), retained).slice(0, limit);
  }
  const { rows } = await context.query(
    `${pastRetentionObjectsQuery(population, cursor)}
    ${BY_OBJECT}
    LIMIT ${limit}`,
    'virtual-objects/past-retention',
  );
  return rows.map(identityFromLockName);
}
