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
import { vqueueEntriesTable } from './vqueue.js';
import { usesQueryEngineV2, usesVqueueTargetColumns } from '../uiFeatures.js';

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
  query: string;
  hidesVqueueCount: boolean;
}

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
const MAX_OR_BRANCHES = 50;
const STATE_LOCK_NAME = "concat(service_name, '/', service_key)";

function objectPairsCondition(
  objects: VirtualObjectIdentity[],
  lockName: string,
) {
  const unscoped: string[] = [];
  const pairs: string[] = [];
  for (const object of objects) {
    const name = lockNameOf(object);
    if (object.scope === undefined) {
      unscoped.push(name);
    } else {
      pairs.push(`(${quoteSqlString(object.scope)}, ${quoteSqlString(name)})`);
    }
  }
  const conditions: string[] = [];
  if (unscoped.length) {
    conditions.push(
      `(scope IS NULL AND ${lockName} IN (${quotedList(unscoped)}))`,
    );
  }
  if (pairs.length) {
    conditions.push(`(scope, ${lockName}) IN (${pairs.join(', ')})`);
  }
  return anyOf(conditions);
}

export function lockNamesCondition(objects: VirtualObjectIdentity[]) {
  const groups = groupByScope(objects);
  const condition =
    groups.size > MAX_OR_BRANCHES
      ? objectPairsCondition(objects, 'lock_name')
      : anyOf(
          Array.from(
            groups,
            ([scope, group]) =>
              `(${scopeCondition(scope)} AND lock_name IN (${quotedList(group.map(lockNameOf))}))`,
          ),
        );
  return objects.length > MAX_POINT_READS
    ? `CASE WHEN ${condition} THEN 1 ELSE 0 END = 1`
    : condition;
}

export function stateObjectsCondition(objects: VirtualObjectIdentity[]) {
  const groups = groupByScope(objects);
  const serviceKeys = `service_key IN (${quotedList(objects.map(({ key }) => key))})`;
  const exactObjects: string[] = [];
  for (const [scope, group] of groups) {
    const keysByService = new Map<string, string[]>();
    for (const { service, key } of group) {
      const keys = keysByService.get(service);
      if (keys) keys.push(key);
      else keysByService.set(service, [key]);
    }
    if (exactObjects.length + keysByService.size > MAX_OR_BRANCHES) {
      return `${serviceKeys}
          AND ${objectPairsCondition(objects, STATE_LOCK_NAME)}`;
    }
    for (const [service, keys] of keysByService) {
      exactObjects.push(
        `(service_name = ${quoteSqlString(service)}${groups.size > 1 ? ` AND ${scopeCondition(scope)}` : ''} AND service_key IN (${quotedList(keys)}))`,
      );
    }
  }
  return `${anyOf(Array.from(groups.keys(), scopeCondition))}
          AND ${serviceKeys}
          AND ${anyOf(exactObjects)}`;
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
    `${STATE_LOCK_NAME} AS lock_name`,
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

export function waitingLockHolders(
  context: QueryContext,
  { services }: VirtualObjectPopulation,
  status?: VirtualObjectStatus,
): WaitingLockHolders | undefined {
  if (status !== undefined && status !== 'queued' && status !== 'backing-off') {
    return undefined;
  }
  const { table, queueId } = vqueueEntriesTable(context.features);
  const serviceClause = usesVqueueTargetColumns(context)
    ? ` AND target_service_name IN (${quotedList(services)})`
    : '';
  return {
    query: `SELECT ${queueId} AS holder_queue_id, MAX(CASE WHEN status = 'backing-off' THEN 1 ELSE 0 END) AS holder_backs_off FROM ${table} WHERE stage = 'inbox' AND has_lock = true${serviceClause} GROUP BY ${queueId}`,
    hidesVqueueCount: !usesQueryEngineV2(context),
  };
}

function statusRankColumn(joinsLockHolders: boolean) {
  const conditions: [string, VirtualObjectStatus][] = [
    ['num_running > 0', 'running'],
    ...(joinsLockHolders
      ? [
          ['num_inbox > 0 AND holder_backs_off = 1', 'backing-off'] satisfies [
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

function inboxColumn(joinsLockHolders: boolean) {
  return joinsLockHolders
    ? 'num_inbox - CASE WHEN num_inbox > 0 AND holder_queue_id IS NOT NULL THEN 1 ELSE 0 END AS inbox'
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

const INSTANCE_SOURCE_COLUMNS = [
  'id',
  'limit_key',
  'last_enqueued_at',
  'num_inbox',
  'num_running',
  'num_suspended',
  'num_paused',
];
const NO_VQUEUES_OF_UNKNOWN_COUNT = `SELECT ${[
  'lock_name',
  'scope',
  ...INSTANCE_SOURCE_COLUMNS,
]
  .map((column) => `NULL AS ${column}`)
  .join(', ')} FROM (SELECT UNNEST(RANGE(0)))`;

function instanceRows(
  population: VirtualObjectPopulation,
  lockHolders: WaitingLockHolders | undefined,
  { columns = [], condition }: { columns?: string[]; condition?: string } = {},
) {
  const joinsLockHolders = lockHolders !== undefined;
  const instanceColumns = [
    statusRankColumn(joinsLockHolders),
    inboxColumn(joinsLockHolders),
    'last_enqueued_at',
    ...columns,
  ];
  if (!lockHolders) {
    return vqueueRows(population, instanceColumns, condition);
  }
  const vqueues = [vqueueRows(population, INSTANCE_SOURCE_COLUMNS, condition)];
  if (lockHolders.hidesVqueueCount) {
    vqueues.push(NO_VQUEUES_OF_UNKNOWN_COUNT);
  }
  return `SELECT ${['lock_name', 'scope', ...instanceColumns].join(', ')}
      FROM (${lockHolders.query})
      RIGHT JOIN (
      ${vqueues.join('\n      UNION ALL\n      ')}
      ) ON holder_queue_id = id`;
}

export function queuesQuery(
  population: VirtualObjectPopulation,
  lockHolders: WaitingLockHolders | undefined,
  objects?: VirtualObjectIdentity[],
) {
  return instanceRows(population, lockHolders, {
    columns: ['limit_key'],
    condition: objects && `\n        AND ${lockNamesCondition(objects)}`,
  });
}

export function instancesQuery(
  population: VirtualObjectPopulation,
  lockHolders: WaitingLockHolders | undefined,
) {
  return population.stateConditions.length
    ? groupByObject(
        [
          instanceRows(population, lockHolders, {
            columns: [`${LISTED_ROW} AS source`],
          }),
          stateRows(population, [
            'NULL AS status_rank',
            '0 AS inbox',
            'NULL AS last_enqueued_at',
          ]),
        ],
        matchesEveryStateFilter(population, [LISTED_ROW]),
      )
    : `${instanceRows(population, lockHolders, { condition: '\n        AND scope IS NULL' })}
      UNION ALL
      ${groupByObject([instanceRows(population, lockHolders, { condition: '\n        AND scope IS NOT NULL' })])}`;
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
  const condition = `${objects ? `\n        AND ${stateObjectsCondition(objects)}` : ''}${afterObject(STATE_LOCK_NAME, cursor)}`;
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
      ${stateRows(population, [], afterObject(STATE_LOCK_NAME, cursor))}
    )
    GROUP BY lock_name, scope
    HAVING ${matchesEveryStateFilter(population)}`;
}
