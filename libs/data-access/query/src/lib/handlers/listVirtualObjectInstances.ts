import type { components } from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from './shared.js';
import {
  getObjectsWithState,
  getPastRetentionObjects,
} from './pastRetentionObjects.js';
import {
  getWaitingLockHolders,
  identityFromLockName,
  instancesQuery,
  lockNameOf,
  lockNamesCondition,
  objectsWithStateQuery,
  parseVirtualObjectPopulation,
  queuesQuery,
  quotedList,
  STATUS_BY_RANK,
  virtualObjectIdentityId,
  type VirtualObjectIdentity,
  type VirtualObjectPopulation,
} from './virtualObjectInstances.js';

export type ListVirtualObjectInstancesArgs =
  components['schemas']['ListVirtualObjectInstancesRequest'];
type ListResponse = components['schemas']['ListVirtualObjectInstancesResponse'];
type VirtualObjectInstance = components['schemas']['VirtualObjectInstance'];
type Cursor = components['schemas']['VirtualObjectInstancesCursor'];
type Sort = components['schemas']['VirtualObjectInstancesSort'];

const PAGE_SIZE = 250;
const SAMPLE_SIZE = 1_000;
const MIN_SAMPLE_MATCHES = 100;
const DEFAULT_SORT: Sort = { field: 'last_enqueued_at', order: 'DESC' };
const SORT_FIELDS = new Set<string>(['last_enqueued_at', 'inbox']);

function cursorCondition({ field, order }: Sort, cursor: Cursor) {
  const lockName = quoteSqlString(lockNameOf(cursor));
  const afterIdentity =
    cursor.scope === undefined
      ? `(lock_name > ${lockName} OR (lock_name = ${lockName} AND scope IS NOT NULL))`
      : `(lock_name > ${lockName} OR (lock_name = ${lockName} AND scope > ${quoteSqlString(cursor.scope)}))`;
  const value = field === 'inbox' ? cursor.inbox : cursor.lastEnqueuedAt;
  if (value === undefined) {
    return `(${field} IS NULL AND ${afterIdentity})`;
  }
  const literal =
    typeof value === 'number' ? String(value) : quoteSqlString(value);
  const after = order === 'ASC' ? '>' : '<';
  return `(${field} ${after} ${literal} OR (${field} = ${literal} AND ${afterIdentity}) OR ${field} IS NULL)`;
}

async function getLockHolderHandlers(
  context: QueryContext,
  busyInstances: VirtualObjectInstance[],
) {
  if (busyInstances.length === 0) return new Map<string, string>();
  const { rows: locks } = await context.query(
    `SELECT lock_name, scope, acquired_by
    FROM sys_locks
    WHERE acquired_by IS NOT NULL
      AND ${lockNamesCondition(busyInstances)}`,
    'virtual-objects/lock-holders',
  );
  const invocationIds = locks
    .map(({ acquired_by }) => String(acquired_by))
    .filter((id) => id.startsWith('inv_'));
  if (invocationIds.length === 0) return new Map<string, string>();
  const { rows: invocations } = await context.query(
    `SELECT id, target_handler_name
    FROM sys_invocation_status
    WHERE id IN (${quotedList(invocationIds)})`,
    'virtual-objects/lock-holder-handlers',
  );
  const handlerById = new Map(
    invocations.map(({ id, target_handler_name }) => [
      String(id),
      String(target_handler_name),
    ]),
  );
  return new Map(
    locks.flatMap((lock) => {
      const handler = handlerById.get(String(lock.acquired_by));
      return handler
        ? [
            [
              virtualObjectIdentityId(identityFromLockName(lock)),
              handler,
            ] as const,
          ]
        : [];
    }),
  );
}

interface RetainedPage {
  rows: Record<string, unknown>[];
  /** The row to continue after, when there are more. */
  last?: Record<string, unknown>;
}

function toPage(rows: Record<string, unknown>[]): RetainedPage {
  return {
    rows: rows.slice(0, PAGE_SIZE),
    last: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1] : undefined,
  };
}

async function getRetainedPage(
  context: QueryContext,
  population: VirtualObjectPopulation,
  { status, sort = DEFAULT_SORT, cursor }: ListVirtualObjectInstancesArgs,
  objects?: VirtualObjectIdentity[],
): Promise<RetainedPage> {
  const waitingLockHolders = await getWaitingLockHolders(context, population);
  const conditions = [
    ...(status ? [`status_rank = ${STATUS_BY_RANK.indexOf(status)}`] : []),
    ...(cursor ? [cursorCondition(sort, cursor)] : []),
  ].join('\n      AND ');
  const order = `${sort.field} ${sort.order === 'ASC' ? 'ASC' : 'DESC'} NULLS LAST, lock_name ASC, scope ASC NULLS FIRST`;

  // Too many objects match the state filters to look them up by name, so it
  // is likely that enough of the first ones match.
  const isSample = population.stateConditions.length > 0 && !objects;
  const { rows: queues } = await context.query(
    `SELECT *
    FROM (
    ${queuesQuery(population, waitingLockHolders, objects)}
    )${conditions ? `\n    WHERE limit_key IS NOT NULL OR (${conditions})` : ''}
    ORDER BY limit_key IS NULL ASC, ${order}
    LIMIT ${isSample ? SAMPLE_SIZE : PAGE_SIZE + 1}`,
    'virtual-objects/queues',
  );
  // Only an object whose invocations use limit keys can have several VQueues.
  // Those come first, so without one, each row is a whole object.
  if (queues[0]?.limit_key == null) {
    if (!isSample) return toPage(queues);
    const matches = await keepObjectsWithState(context, population, queues);
    if (queues.length < SAMPLE_SIZE || matches.length > PAGE_SIZE) {
      return toPage(matches);
    }
    if (matches.length >= MIN_SAMPLE_MATCHES) {
      return { rows: matches, last: queues.at(-1) };
    }
  }

  const { rows } = await context.query(
    `SELECT *
    FROM (
    ${instancesQuery(population, waitingLockHolders)}
    )${conditions ? `\n    WHERE ${conditions}` : ''}
    ORDER BY ${order}
    LIMIT ${PAGE_SIZE + 1}`,
    'virtual-objects/instances',
  );
  return toPage(rows);
}

async function keepObjectsWithState(
  context: QueryContext,
  population: VirtualObjectPopulation,
  rows: Record<string, unknown>[],
) {
  if (rows.length === 0) return [];
  const { rows: matches } = await context.query(
    objectsWithStateQuery(population, {
      objects: rows.map(identityFromLockName),
    }),
    'virtual-objects/sample-with-state',
  );
  const matchingIds = new Set(
    matches.map((row) => virtualObjectIdentityId(identityFromLockName(row))),
  );
  return rows.filter((row) =>
    matchingIds.has(virtualObjectIdentityId(identityFromLockName(row))),
  );
}

function toInstance(row: Record<string, unknown>): VirtualObjectInstance {
  return {
    ...identityFromLockName(row),
    status: STATUS_BY_RANK[Number(row.status_rank)] ?? 'idle',
    inbox: Number(row.inbox),
    ...(row.last_enqueued_at != null
      ? { lastEnqueuedAt: String(row.last_enqueued_at) }
      : {}),
  };
}

async function getRetainedInstances(
  context: QueryContext,
  population: VirtualObjectPopulation,
  args: ListVirtualObjectInstancesArgs,
  objects?: VirtualObjectIdentity[],
) {
  const page = await getRetainedPage(context, population, args, objects);
  const instances = page.rows.map(toInstance);
  const handlers = await getLockHolderHandlers(
    context,
    instances.filter(({ status }) => status !== 'idle'),
  );
  return {
    rows: instances.map((instance) => {
      const handler = handlers.get(virtualObjectIdentityId(instance));
      return handler ? { ...instance, handler } : instance;
    }),
    last: page.last && toInstance(page.last),
  };
}

function toPastRetentionInstance(
  identity: VirtualObjectIdentity,
): VirtualObjectInstance {
  return { ...identity, status: 'idle', inbox: 0, isPastRetention: true };
}

function cursorAt({
  service,
  key,
  scope,
  inbox,
  lastEnqueuedAt,
  isPastRetention,
}: VirtualObjectInstance): Cursor {
  return {
    service,
    key,
    ...(scope !== undefined ? { scope } : {}),
    inbox,
    ...(lastEnqueuedAt !== undefined ? { lastEnqueuedAt } : {}),
    ...(isPastRetention ? { isPastRetention } : {}),
  };
}

export async function listVirtualObjectInstances(
  this: QueryContext,
  args: ListVirtualObjectInstancesArgs,
) {
  const { population, error } = parseVirtualObjectPopulation(args);
  if (error) {
    return new Response(error, { status: 400 });
  }
  if (args.sort && !SORT_FIELDS.has(args.sort.field)) {
    return new Response(`Unsupported sort field: ${args.sort.field}`, {
      status: 400,
    });
  }
  if (population.services.length === 0) {
    return Response.json({ rows: [] } satisfies ListResponse);
  }

  const { status, cursor } = args;
  const pastRetentionCursor = cursor?.isPastRetention ? cursor : undefined;
  const startsWithObjects =
    population.stateConditions.length > 0 || pastRetentionCursor !== undefined;
  const objects = startsWithObjects
    ? await getObjectsWithState(this, population, pastRetentionCursor)
    : undefined;
  if (objects?.length === 0) {
    return Response.json({ rows: [] } satisfies ListResponse);
  }

  const retained = pastRetentionCursor
    ? { rows: [], last: undefined }
    : await getRetainedInstances(this, population, args, objects);
  if (retained.last) {
    return Response.json({
      rows: retained.rows,
      nextCursor: cursorAt(retained.last),
    } satisfies ListResponse);
  }
  if (status !== undefined && status !== 'idle') {
    return Response.json({ rows: retained.rows } satisfies ListResponse);
  }

  const hasEveryRetained = cursor === undefined && status === undefined;
  const limit = PAGE_SIZE - retained.rows.length || PAGE_SIZE;
  try {
    const pastRetention = await getPastRetentionObjects(this, population, {
      cursor: pastRetentionCursor,
      limit: limit + 1,
      retained: hasEveryRetained ? retained.rows : undefined,
      objects:
        startsWithObjects || hasEveryRetained
          ? objects
          : await getObjectsWithState(this, population),
    });
    const page = pastRetention.slice(0, limit).map(toPastRetentionInstance);
    const last = pastRetention.length > limit ? page.at(-1) : undefined;
    return Response.json({
      rows: [...retained.rows, ...page],
      ...(last ? { nextCursor: cursorAt(last) } : {}),
    } satisfies ListResponse);
  } catch (error) {
    if (retained.rows.length === 0) throw error;
    return Response.json({
      rows: retained.rows,
      isIncomplete: true,
    } satisfies ListResponse);
  }
}
