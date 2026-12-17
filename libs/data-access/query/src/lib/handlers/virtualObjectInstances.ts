import type { components } from '@restate/data-access-admin-api-spec';
import { quoteSqlString, type QueryContext } from './shared.js';
import {
  parseStructuredStringFilters,
  structuredStringFilterClause,
  type StructuredStringFilter,
} from './structuredStringFilters.js';
import {
  hasRowsFrom,
  LISTED_ROW,
  parseStateFilters,
  stateFilterBit,
} from './stateFilters.js';
import { columnAs, vqueueEntriesTable } from './vqueue.js';
import { usesVqueueTargetColumns } from '../uiFeatures.js';

export type VirtualObjectIdentity =
  components['schemas']['VirtualObjectIdentity'];
export type VirtualObjectInstancesPopulation =
  components['schemas']['VirtualObjectInstancesPopulation'];

type VirtualObjectStatus = components['schemas']['VirtualObjectInstanceStatus'];
type PopulationFilter = StructuredStringFilter<'key' | 'scope'>;

export interface VirtualObjectPopulation {
  services: string[];
  filters: PopulationFilter[];
  stateConditions: string[];
}

export interface WaitingLockHolders {
  backingOffVqueueIds: string[];
  otherVqueueIds: string[];
}

const MAX_WAITING_LOCK_HOLDERS = 10_000;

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
  lock_name?: unknown;
  scope?: unknown;
}): VirtualObjectIdentity {
  const lockName = String(row.lock_name);
  const separator = lockName.indexOf('/');
  return {
    service: lockName.slice(0, separator),
    key: lockName.slice(separator + 1),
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
  const { stateConditions, error: stateError } = parseStateFilters(
    args.stateFilters,
  );
  return {
    population: { services: args.services, filters, stateConditions },
    error: error ?? stateError,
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

const MAX_POINT_READS = 1_000;

export function lockNamesCondition(objects: VirtualObjectIdentity[]) {
  const condition = anyOf(
    Array.from(
      groupByScope(objects),
      ([scope, group]) =>
        `(${scopeCondition(scope)} AND lock_name IN (${quotedList(group.map(lockNameOf))}))`,
    ),
  );
  // The server turns a short list into point reads. For a long one, planning
  // them takes longer than reading the whole table, and `CASE` prevents that.
  return objects.length > MAX_POINT_READS
    ? `CASE WHEN ${condition} THEN 1 ELSE 0 END = 1`
    : condition;
}

export function stateObjectsCondition(objects: VirtualObjectIdentity[]) {
  const scopes = Array.from(groupByScope(objects).keys());
  const exactObjects = anyOf(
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
          `(service_name = ${quoteSqlString(service)}${scopes.length > 1 ? ` AND ${scopeCondition(scope)}` : ''} AND service_key IN (${quotedList(keys)}))`,
      );
    }).flat(),
  );
  return `${anyOf(scopes.map(scopeCondition))}
          AND service_key IN (${quotedList(objects.map(({ key }) => key))})
          AND ${exactObjects}`;
}

export const STATUS_BY_RANK: VirtualObjectStatus[] = [
  'idle',
  'queued',
  'suspended',
  'paused',
  'backing-off',
  'running',
];

const HAS_ENTRIES =
  'num_inbox + num_running + num_suspended + num_paused + num_finished > 0';

function vqueueRows(
  { services, filters }: VirtualObjectPopulation,
  columns: string[],
  condition = '',
) {
  return `SELECT ${['lock_name', 'scope', ...columns].join(', ')}
      FROM sys_vqueue_meta
      WHERE service_name IN (${quotedList(services)})
        AND lock_name IS NOT NULL
        AND ${HAS_ENTRIES}${condition}${structuredStringFilterClause(filters, {
          key: "SUBSTR(lock_name, STRPOS(lock_name, '/') + 1)",
          scope: 'scope',
        })}`;
}

function stateRows(
  { services, filters, stateConditions }: VirtualObjectPopulation,
  columns: string[] = [],
  condition = '',
) {
  const [firstCondition, ...otherConditions] = stateConditions;
  const stateClause = otherConditions.length
    ? `\n        AND ((${stateConditions.join(') OR (')}))`
    : firstCondition
      ? `\n        AND ${firstCondition}`
      : '';
  const source = otherConditions.length
    ? stateConditions
        .map(
          (stateCondition, index) =>
            `CASE WHEN ${stateCondition} THEN ${stateFilterBit(index)} ELSE 0 END`,
        )
        .join(' + ')
    : stateFilterBit(0);
  return `SELECT ${[
    "concat(service_name, '/', service_key) AS lock_name",
    'scope',
    ...columns,
    `${source} AS source`,
  ].join(', ')}
      FROM state
      WHERE service_name IN (${quotedList(services)})${stateClause}${condition}${structuredStringFilterClause(
        filters,
        { key: 'service_key', scope: 'scope' },
      )}`;
}

function matchesEveryStateFilter(
  { stateConditions }: VirtualObjectPopulation,
  sources: number[] = [],
) {
  const stateSources = stateConditions.length
    ? stateConditions.map((_, index) => stateFilterBit(index))
    : [stateFilterBit(0)];
  return hasRowsFrom([...sources, ...stateSources]);
}

export async function getWaitingLockHolders(
  context: QueryContext,
  { services }: VirtualObjectPopulation,
): Promise<WaitingLockHolders> {
  const entries = vqueueEntriesTable(context.features);
  const serviceClause = usesVqueueTargetColumns(context)
    ? `\n      AND target_service_name IN (${quotedList(services)})`
    : '';
  const { rows } = await context.query(
    `SELECT ${columnAs(entries.queueId, 'id')}, status
    FROM ${entries.table}
    WHERE stage = 'inbox'
      AND has_lock = true${serviceClause}
    LIMIT ${MAX_WAITING_LOCK_HOLDERS}`,
    'virtual-objects/waiting-lock-holders',
  );
  const idsWhere = (isBackingOff: boolean) =>
    rows
      .filter(({ status }) => (status === 'backing-off') === isBackingOff)
      .map(({ id }) => String(id));
  return {
    backingOffVqueueIds: idsWhere(true),
    otherVqueueIds: idsWhere(false),
  };
}

function holdsLockInInbox(vqueueIds: string[]) {
  return `num_inbox > 0 AND id IN (${quotedList(vqueueIds)})`;
}

function statusRankColumn({ backingOffVqueueIds }: WaitingLockHolders) {
  const conditions: [string, VirtualObjectStatus][] = [
    ['num_running > 0', 'running'],
    ...(backingOffVqueueIds.length
      ? [
          [holdsLockInInbox(backingOffVqueueIds), 'backing-off'] satisfies [
            string,
            VirtualObjectStatus,
          ],
        ]
      : []),
    ['num_paused > 0', 'paused'],
    ['num_suspended > 0', 'suspended'],
    ['num_inbox > 0', 'queued'],
  ];
  return `CASE ${conditions
    .map(
      ([condition, status]) =>
        `WHEN ${condition} THEN ${STATUS_BY_RANK.indexOf(status)}`,
    )
    .join(' ')} ELSE ${STATUS_BY_RANK.indexOf('idle')} END AS status_rank`;
}

function inboxColumn({
  backingOffVqueueIds,
  otherVqueueIds,
}: WaitingLockHolders) {
  const vqueueIds = [...backingOffVqueueIds, ...otherVqueueIds];
  return vqueueIds.length
    ? `num_inbox - CASE WHEN ${holdsLockInInbox(vqueueIds)} THEN 1 ELSE 0 END AS inbox`
    : 'num_inbox AS inbox';
}

function groupByObject(rows: string[], having = '') {
  return `SELECT
        lock_name,
        scope,
        MAX(status_rank) AS status_rank,
        SUM(inbox) AS inbox,
        MAX(last_enqueued_at) AS last_enqueued_at
      FROM (
      ${rows.join('\n      UNION ALL\n      ')}
      )
      GROUP BY lock_name, scope${having ? `\n      HAVING ${having}` : ''}`;
}

function instanceColumns(waitingLockHolders: WaitingLockHolders) {
  return [
    statusRankColumn(waitingLockHolders),
    inboxColumn(waitingLockHolders),
    'last_enqueued_at',
  ];
}

export function queuesQuery(
  population: VirtualObjectPopulation,
  waitingLockHolders: WaitingLockHolders,
  objects?: VirtualObjectIdentity[],
) {
  return vqueueRows(
    population,
    ['limit_key', ...instanceColumns(waitingLockHolders)],
    objects && `\n        AND ${lockNamesCondition(objects)}`,
  );
}

export function instancesQuery(
  population: VirtualObjectPopulation,
  waitingLockHolders: WaitingLockHolders,
) {
  const columns = instanceColumns(waitingLockHolders);
  return population.stateConditions.length
    ? groupByObject(
        [
          vqueueRows(population, [...columns, `${LISTED_ROW} AS source`]),
          stateRows(population, [
            'NULL AS status_rank',
            '0 AS inbox',
            'NULL AS last_enqueued_at',
          ]),
        ],
        matchesEveryStateFilter(population, [LISTED_ROW]),
      )
    : `${vqueueRows(population, columns, '\n        AND scope IS NULL')}
      UNION ALL
      ${groupByObject([vqueueRows(population, columns, '\n        AND scope IS NOT NULL')])}`;
}

function afterObject(lockName: string, cursor?: VirtualObjectIdentity) {
  if (!cursor) return '';
  const last = quoteSqlString(lockNameOf(cursor));
  const afterScope =
    cursor.scope === undefined
      ? 'scope IS NOT NULL'
      : `scope > ${quoteSqlString(cursor.scope)}`;
  return `\n        AND (${lockName} > ${last} OR (${lockName} = ${last} AND ${afterScope}))`;
}

export function objectsWithStateQuery(
  population: VirtualObjectPopulation,
  {
    cursor,
    objects,
  }: { cursor?: VirtualObjectIdentity; objects?: VirtualObjectIdentity[] } = {},
) {
  const condition = `${objects ? `\n        AND ${stateObjectsCondition(objects)}` : ''}${afterObject("concat(service_name, '/', service_key)", cursor)}`;
  return `SELECT lock_name, scope
    FROM (
      ${stateRows(population, [], condition)}
    )
    GROUP BY lock_name, scope${population.stateConditions.length > 1 ? `\n    HAVING ${matchesEveryStateFilter(population)}` : ''}`;
}

export function retainedObjectsQuery(objects: VirtualObjectIdentity[]) {
  return `SELECT lock_name, scope
    FROM sys_vqueue_meta
    WHERE ${HAS_ENTRIES}
      AND ${lockNamesCondition(objects)}`;
}

export function pastRetentionObjectsQuery(
  population: VirtualObjectPopulation,
  cursor?: VirtualObjectIdentity,
) {
  return `SELECT lock_name, scope
    FROM (
      ${vqueueRows(population, [`${LISTED_ROW} AS source`], afterObject('lock_name', cursor))}
      UNION ALL
      ${stateRows(population, [], afterObject("concat(service_name, '/', service_key)", cursor))}
    )
    GROUP BY lock_name, scope
    HAVING ${matchesEveryStateFilter(population)}`;
}
