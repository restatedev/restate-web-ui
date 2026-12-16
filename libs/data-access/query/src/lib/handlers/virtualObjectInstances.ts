import type { components } from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from './shared.js';
import {
  parseStructuredStringFilters,
  structuredStringFilterClause,
  type StructuredStringFilter,
} from './structuredStringFilters.js';
import { usesVqueueTargetColumns } from '../uiFeatures.js';

export type VirtualObjectIdentity =
  components['schemas']['VirtualObjectIdentity'];
export type VirtualObjectInstancesPopulation =
  components['schemas']['VirtualObjectInstancesPopulation'];

type PopulationFilter = StructuredStringFilter<'key' | 'scope'>;

export interface VirtualObjectPopulation {
  services: string[];
  filters: PopulationFilter[];
  objects?: VirtualObjectIdentity[];
}

const MAX_BACKING_OFF_VQUEUES = 10_000;

export function quotedList(values: Iterable<string>) {
  return Array.from(new Set(values), quoteSqlString).join(', ');
}

export function lockNameOf({ service, key }: VirtualObjectIdentity) {
  return `${service}/${key}`;
}

export function virtualObjectIdentityId({
  service,
  key,
  scope,
}: VirtualObjectIdentity) {
  return JSON.stringify([service, key, scope ?? null]);
}

export function identityFromLockName(row: {
  service_name?: unknown;
  lock_name?: unknown;
  scope?: unknown;
}): VirtualObjectIdentity {
  const service = String(row.service_name);
  return {
    service,
    key: String(row.lock_name).slice(service.length + 1),
    ...(row.scope != null ? { scope: String(row.scope) } : {}),
  };
}

export function parseVirtualObjectPopulation(
  args: VirtualObjectInstancesPopulation,
): { population: VirtualObjectPopulation; error?: string } {
  const { filters, error } = parseStructuredStringFilters(args.filters, [
    'key',
    'scope',
  ]);
  return {
    population: { services: args.services, filters, objects: args.objects },
    error,
  };
}

function groupByScope(objects: VirtualObjectIdentity[]) {
  const groups = new Map<string | undefined, VirtualObjectIdentity[]>();
  for (const object of objects) {
    const group = groups.get(object.scope);
    if (group) group.push(object);
    else groups.set(object.scope, [object]);
  }
  return groups;
}

function scopeCondition(scope: string | undefined) {
  return scope === undefined
    ? 'scope IS NULL'
    : `scope = ${quoteSqlString(scope)}`;
}

function anyOf(conditions: string[]) {
  return conditions.length === 1
    ? String(conditions[0])
    : `(${conditions.join(' OR ')})`;
}

function perScopeCondition(
  objects: VirtualObjectIdentity[],
  condition: (objects: VirtualObjectIdentity[]) => string,
) {
  return anyOf(
    Array.from(
      groupByScope(objects),
      ([scope, group]) => `(${scopeCondition(scope)} AND ${condition(group)})`,
    ),
  );
}

export function lockNamesCondition(objects: VirtualObjectIdentity[]) {
  return perScopeCondition(
    objects,
    (group) => `lock_name IN (${quotedList(group.map(lockNameOf))})`,
  );
}

export function targetKeysCondition(objects: VirtualObjectIdentity[]) {
  return perScopeCondition(
    objects,
    (group) =>
      `target_service_key IN (${quotedList(group.map(({ key }) => key))})`,
  );
}

export function stateObjectsCondition(objects: VirtualObjectIdentity[]) {
  return anyOf(
    Array.from(groupByScope(objects), ([scope, group]) => {
      const keysByService = new Map<string, string[]>();
      for (const { service, key } of group) {
        const keys = keysByService.get(service);
        if (keys) keys.push(key);
        else keysByService.set(service, [key]);
      }
      return Array.from(
        keysByService,
        ([service, keys]) =>
          `(service_name = ${quoteSqlString(service)} AND ${scopeCondition(scope)} AND service_key IN (${quotedList(keys)}))`,
      );
    }).flat(),
  );
}

export function populationClause(population: VirtualObjectPopulation) {
  const objects = population.objects
    ? `\n      AND ${lockNamesCondition(population.objects)}`
    : '';
  return `service_name IN (${quotedList(population.services)})
      AND lock_name IS NOT NULL${objects}${structuredStringFilterClause(
        population.filters,
        {
          key: "SUBSTR(lock_name, STRPOS(lock_name, '/') + 1)",
          scope: 'scope',
        },
      )}`;
}

export async function getBackingOffVqueueIds(
  context: QueryContext,
  { services }: VirtualObjectPopulation,
) {
  const serviceClause = usesVqueueTargetColumns(context)
    ? `\n      AND target_service_name IN (${quotedList(services)})`
    : '';
  const { rows } = await context.query(
    `SELECT id
    FROM sys_vqueues
    WHERE stage = 'inbox'
      AND status = 'backing-off'
      AND has_lock = true${serviceClause}
    LIMIT ${MAX_BACKING_OFF_VQUEUES}`,
    'virtual-objects/backing-off-vqueues',
  );
  return rows.map(({ id }) => String(id));
}

export function instancesWithStatusQuery(
  population: VirtualObjectPopulation,
  backingOffVqueueIds: string[],
) {
  const backingOff = backingOffVqueueIds.length
    ? `SUM(CASE WHEN id IN (${quotedList(backingOffVqueueIds)}) THEN 1 ELSE 0 END)`
    : '';
  return `SELECT
      service_name,
      lock_name,
      scope,
      CASE
        WHEN SUM(num_running) > 0 THEN 'running'${backingOff ? `\n        WHEN ${backingOff} > 0 THEN 'backing-off'` : ''}
        WHEN SUM(num_paused) > 0 THEN 'paused'
        WHEN SUM(num_suspended) > 0 THEN 'suspended'
        WHEN SUM(num_inbox) > 0 THEN 'queued'
        ELSE 'idle'
      END AS status,
      SUM(num_inbox)${backingOff ? ` - ${backingOff}` : ''} AS inbox,
      MAX(last_enqueued_at) AS last_enqueued_at
    FROM sys_vqueue_meta
    WHERE ${populationClause(population)}
    GROUP BY service_name, lock_name, scope`;
}
