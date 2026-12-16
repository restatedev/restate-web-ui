import type { components } from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from './shared.js';
import {
  getBackingOffVqueueIds,
  identityFromLockName,
  instancesWithStatusQuery,
  lockNameOf,
  lockNamesCondition,
  parseVirtualObjectPopulation,
  quotedList,
  virtualObjectIdentityId,
} from './virtualObjectInstances.js';

export type ListVirtualObjectInstancesArgs =
  components['schemas']['ListVirtualObjectInstancesRequest'];
type VirtualObjectInstance = components['schemas']['VirtualObjectInstance'];
type Cursor = components['schemas']['VirtualObjectInstancesCursor'];
type Sort = components['schemas']['VirtualObjectInstancesSort'];

const PAGE_SIZE = 250;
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
  const serviceByLockName = new Map(
    busyInstances.map((instance) => [lockNameOf(instance), instance.service]),
  );
  return new Map(
    locks.flatMap((lock) => {
      const handler = handlerById.get(String(lock.acquired_by));
      return handler
        ? [
            [
              virtualObjectIdentityId(
                identityFromLockName({
                  ...lock,
                  service_name: serviceByLockName.get(String(lock.lock_name)),
                }),
              ),
              handler,
            ] as const,
          ]
        : [];
    }),
  );
}

export async function listVirtualObjectInstances(
  this: QueryContext,
  args: ListVirtualObjectInstancesArgs,
) {
  const { population, error } = parseVirtualObjectPopulation(args);
  if (error) {
    return new Response(error, { status: 400 });
  }
  const sort = args.sort ?? DEFAULT_SORT;
  if (!SORT_FIELDS.has(sort.field)) {
    return new Response(`Unsupported sort field: ${sort.field}`, {
      status: 400,
    });
  }
  if (population.services.length === 0 || population.objects?.length === 0) {
    return Response.json({ rows: [] });
  }

  const backingOffVqueueIds = await getBackingOffVqueueIds(this, population);
  const conditions = [
    ...(args.status ? [`status = ${quoteSqlString(args.status)}`] : []),
    ...(args.cursor ? [cursorCondition(sort, args.cursor)] : []),
  ];
  const { rows: page } = await this.query(
    `SELECT *
    FROM (
    ${instancesWithStatusQuery(population, backingOffVqueueIds)}
    )${conditions.length ? `\n    WHERE ${conditions.join('\n      AND ')}` : ''}
    ORDER BY ${sort.field} ${sort.order === 'ASC' ? 'ASC' : 'DESC'} NULLS LAST, lock_name ASC, scope ASC NULLS FIRST
    LIMIT ${PAGE_SIZE + 1}`,
    'virtual-objects/instances',
  );

  const instances = page
    .slice(0, PAGE_SIZE)
    .map<VirtualObjectInstance>((row) => ({
      ...identityFromLockName(row),
      status: row.status,
      inbox: Number(row.inbox),
      ...(row.last_enqueued_at != null
        ? { lastEnqueuedAt: String(row.last_enqueued_at) }
        : {}),
    }));
  const handlers = await getLockHolderHandlers(
    this,
    instances.filter(({ status }) => status !== 'idle'),
  );
  const rows = instances.map((instance) => {
    const handler = handlers.get(virtualObjectIdentityId(instance));
    return handler ? { ...instance, handler } : instance;
  });
  const last = rows.at(-1);
  const nextCursor: Cursor | undefined =
    last && page.length > PAGE_SIZE
      ? {
          service: last.service,
          key: last.key,
          ...(last.scope !== undefined ? { scope: last.scope } : {}),
          inbox: last.inbox,
          ...(last.lastEnqueuedAt !== undefined
            ? { lastEnqueuedAt: last.lastEnqueuedAt }
            : {}),
        }
      : undefined;

  return Response.json({ rows, ...(nextCursor ? { nextCursor } : {}) });
}
