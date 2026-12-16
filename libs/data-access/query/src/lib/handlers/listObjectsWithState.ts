import type {
  components,
  FilterItem,
} from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from './shared.js';
import {
  parseStructuredStringFilters,
  quoteSqlContainsPattern,
  structuredStringFilterClause,
  type StructuredStringFilter,
} from './structuredStringFilters.js';
import {
  identityFromLockName,
  lockNamesCondition,
  quotedList,
  virtualObjectIdentityId,
  type VirtualObjectIdentity,
} from './virtualObjectInstances.js';

export type ListObjectsWithStateArgs =
  components['schemas']['ListObjectsWithStateRequest'];

const OBJECTS_LIMIT = 1_000;

function valueCondition(filter: FilterItem) {
  const text = String(('value' in filter && filter.value) || '');
  const exact = quotedList([text, JSON.stringify(text)]);
  switch (filter.operation) {
    case 'EQUALS':
      return `value_utf8 IN (${exact})`;
    case 'NOT_EQUALS':
      return `value_utf8 NOT IN (${exact})`;
    case 'CONTAINS':
      return `value_utf8 ILIKE ${quoteSqlContainsPattern(text)}`;
    case 'NOT_CONTAINS':
      return `value_utf8 NOT ILIKE ${quoteSqlContainsPattern(text)}`;
    default:
      return undefined;
  }
}

export async function findObjectsWithState(
  context: QueryContext,
  services: string[],
  filters: StructuredStringFilter<'key' | 'scope'>[],
  stateFilters: FilterItem[] = [],
): Promise<
  { objects: VirtualObjectIdentity[]; truncated: boolean } | { error: string }
> {
  const stateConditions: string[] = [];
  for (const filter of stateFilters) {
    const condition = valueCondition(filter);
    if (!condition) {
      return {
        error: `Unsupported state filter operation for ${filter.field}: ${filter.operation}`,
      };
    }
    stateConditions.push(
      `\n      AND key = ${quoteSqlString(filter.field)}\n      AND ${condition}`,
    );
  }
  if (services.length === 0) {
    return { objects: [], truncated: false };
  }

  const objectsQuery = `SELECT DISTINCT service_name, service_key, scope
    FROM state
    WHERE service_name IN (${quotedList(services)})${structuredStringFilterClause(
      filters,
      { key: 'service_key', scope: 'scope' },
    )}`;
  const { rows } = await context.query(
    `${(stateConditions.length ? stateConditions : [''])
      .map((condition) => `${objectsQuery}${condition}`)
      .join('\n    INTERSECT\n    ')}
    LIMIT ${OBJECTS_LIMIT + 1}`,
    'state/objects-of-services',
  );
  return {
    objects: rows.slice(0, OBJECTS_LIMIT).map((row) => ({
      service: String(row.service_name),
      key: String(row.service_key),
      ...(row.scope != null ? { scope: String(row.scope) } : {}),
    })),
    truncated: rows.length > OBJECTS_LIMIT,
  };
}

export async function listObjectsWithState(
  this: QueryContext,
  args: ListObjectsWithStateArgs,
) {
  const { filters, error } = parseStructuredStringFilters(args.filters, [
    'key',
    'scope',
  ]);
  if (error) {
    return new Response(error, { status: 400 });
  }
  const found = await findObjectsWithState(
    this,
    args.services,
    filters,
    args.stateFilters,
  );
  if ('error' in found) {
    return new Response(found.error, { status: 400 });
  }
  const { objects, truncated } = found;
  if (objects.length === 0) {
    return Response.json({ objects: [], truncated });
  }

  const { rows: vqueues } = await this.query(
    `SELECT DISTINCT service_name, lock_name, scope
    FROM sys_vqueue_meta
    WHERE service_name IN (${quotedList(args.services)})
      AND ${lockNamesCondition(objects)}`,
    'virtual-objects/objects-with-vqueue',
  );
  const withVqueue = new Set(
    vqueues.map((row) => virtualObjectIdentityId(identityFromLockName(row))),
  );
  return Response.json({
    objects: objects.map((identity) => ({
      ...identity,
      hasVqueue: withVqueue.has(virtualObjectIdentityId(identity)),
    })),
    truncated,
  });
}
