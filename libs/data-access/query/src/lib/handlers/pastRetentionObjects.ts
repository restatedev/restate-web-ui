import type { components } from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from './shared.js';
import { stateFilterClause } from './stateFilters.js';
import { structuredStringFilterClause } from './structuredStringFilters.js';
import {
  parseVirtualObjectPopulation,
  quotedList,
  type VirtualObjectIdentity,
  type VirtualObjectInstancesPopulation,
  type VirtualObjectPopulation,
} from './virtualObjectInstances.js';

export type ListPastRetentionObjectsArgs =
  components['schemas']['ListPastRetentionObjectsRequest'];

const PAGE_SIZE = 250;

function cursorClause(cursor: VirtualObjectIdentity | undefined) {
  if (!cursor) return '';
  const service = quoteSqlString(cursor.service);
  const key = quoteSqlString(cursor.key);
  const afterScope =
    cursor.scope === undefined
      ? 'scope IS NOT NULL'
      : `scope > ${quoteSqlString(cursor.scope)}`;
  return `
      AND (service_name > ${service} OR (service_name = ${service} AND (service_key > ${key} OR (service_key = ${key} AND ${afterScope}))))`;
}

function objectsWithoutVqueueQuery(
  { services, filters, stateConditions }: VirtualObjectPopulation,
  cursor?: VirtualObjectIdentity,
) {
  return `SELECT DISTINCT service_name, service_key, scope
    FROM state
    WHERE service_name IN (${quotedList(services)})${structuredStringFilterClause(
      filters,
      { key: 'service_key', scope: 'scope' },
    )}${cursorClause(cursor)}
      AND NOT EXISTS (
        SELECT 1
        FROM sys_vqueue_meta
        WHERE sys_vqueue_meta.service_name IN (${quotedList(services)})
          AND sys_vqueue_meta.lock_name = concat(state.service_name, '/', state.service_key)
          AND (sys_vqueue_meta.scope IS NOT DISTINCT FROM state.scope)
      )${stateFilterClause(stateConditions, {
        services,
        object: { service: 'state.service_name', key: 'state.service_key' },
        scope: 'state.scope',
      })}`;
}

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
    `${objectsWithoutVqueueQuery(population, args.cursor)}
    ORDER BY service_name ASC, service_key ASC, scope ASC NULLS FIRST
    LIMIT ${PAGE_SIZE + 1}`,
    'virtual-objects/past-retention',
  );
  const objects = rows
    .slice(0, PAGE_SIZE)
    .map<VirtualObjectIdentity>((row) => ({
      service: String(row.service_name),
      key: String(row.service_key),
      ...(row.scope != null ? { scope: String(row.scope) } : {}),
    }));
  return Response.json({
    objects,
    ...(rows.length > PAGE_SIZE ? { nextCursor: objects.at(-1) } : {}),
  });
}

export async function countPastRetentionObjects(
  this: QueryContext,
  args: VirtualObjectInstancesPopulation,
) {
  const { population, error } = parseVirtualObjectPopulation(args);
  if (error) {
    return new Response(error, { status: 400 });
  }
  if (population.services.length === 0) {
    return Response.json({ total: 0 });
  }
  const { rows } = await this.query(
    `SELECT COUNT(*) AS total
    FROM (
    ${objectsWithoutVqueueQuery(population)}
    )`,
    'virtual-objects/past-retention-count',
  );
  return Response.json({ total: Number(rows[0]?.total ?? 0) });
}
