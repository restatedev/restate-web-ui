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
  truncated: boolean;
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

export function lockNamesCondition(objects: VirtualObjectIdentity[]) {
  return anyOf(
    Array.from(
      groupByScope(objects),
      ([scope, group]) =>
        `(${scopeCondition(scope)} AND lock_name IN (${quotedList(group.map(lockNameOf))}))`,
    ),
  );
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

function vqueueRows(
  { services, filters }: VirtualObjectPopulation,
  columns: string[],
  condition = '',
) {
  return `SELECT ${['lock_name', 'scope', ...columns].join(', ')}
      FROM sys_vqueue_meta
      WHERE service_name IN (${quotedList(services)})
        AND lock_name IS NOT NULL
        AND num_inbox + num_running + num_suspended + num_paused + num_finished > 0${condition}${structuredStringFilterClause(
          filters,
          {
            key: "SUBSTR(lock_name, STRPOS(lock_name, '/') + 1)",
            scope: 'scope',
          },
        )}`;
}

function stateSources({
  stateConditions,
}: Pick<VirtualObjectPopulation, 'stateConditions'>) {
  return stateConditions.length ? stateConditions : [undefined];
}

function stateRows(
  { services, filters, stateConditions }: VirtualObjectPopulation,
  columns: string[],
  condition = '',
) {
  return stateSources({ stateConditions }).map(
    (stateCondition, index) => `SELECT ${[
      "concat(service_name, '/', service_key) AS lock_name",
      'scope',
      ...columns,
      `${stateFilterBit(index)} AS source`,
    ].join(', ')}
      FROM state
      WHERE service_name IN (${quotedList(services)})${stateCondition ? `\n        AND ${stateCondition}` : ''}${condition}${structuredStringFilterClause(
        filters,
        { key: 'service_key', scope: 'scope' },
      )}`,
  );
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
    truncated: rows.length >= MAX_WAITING_LOCK_HOLDERS,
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

export function instancesWithStatusQuery(
  population: VirtualObjectPopulation,
  waitingLockHolders: WaitingLockHolders,
) {
  const { stateConditions } = population;
  const columns = [
    statusRankColumn(waitingLockHolders),
    inboxColumn(waitingLockHolders),
    'last_enqueued_at',
  ];
  return stateConditions.length
    ? groupByObject(
        [
          vqueueRows(population, [...columns, `${LISTED_ROW} AS source`]),
          ...stateRows(population, [
            'NULL AS status_rank',
            '0 AS inbox',
            'NULL AS last_enqueued_at',
          ]),
        ],
        hasRowsFrom([
          LISTED_ROW,
          ...stateConditions.map((_, index) => stateFilterBit(index)),
        ]),
      )
    : `${vqueueRows(population, columns, '\n        AND scope IS NULL')}
      UNION ALL
      ${groupByObject([vqueueRows(population, columns, '\n        AND scope IS NOT NULL')])}`;
}

export function instanceCountsQuery(
  population: VirtualObjectPopulation,
  waitingLockHolders: WaitingLockHolders,
  maxRows: number,
) {
  return `SELECT status_rank, sources, COUNT(*) AS num_instances, SUM(num_rows) AS num_rows
    FROM (
      SELECT
        lock_name,
        scope,
        MAX(status_rank) AS status_rank,
        BIT_OR(source) AS sources,
        COUNT(*) AS num_rows
      FROM (
      ${[
        vqueueRows(population, [
          statusRankColumn(waitingLockHolders),
          `${LISTED_ROW} AS source`,
        ]),
        ...stateRows(population, ['0 AS status_rank']),
      ].join('\n      UNION ALL\n      ')}
      LIMIT ${maxRows}
      )
      GROUP BY lock_name, scope
    )
    GROUP BY status_rank, sources`;
}

export function pastRetentionObjectsQuery(
  population: VirtualObjectPopulation,
  cursor?: VirtualObjectIdentity,
) {
  const after = (lockName: string) => {
    if (!cursor) return '';
    const last = quoteSqlString(lockNameOf(cursor));
    const afterScope =
      cursor.scope === undefined
        ? 'scope IS NOT NULL'
        : `scope > ${quoteSqlString(cursor.scope)}`;
    return `\n        AND (${lockName} > ${last} OR (${lockName} = ${last} AND ${afterScope}))`;
  };
  return `SELECT lock_name, scope
    FROM (
      ${[
        vqueueRows(population, [`${LISTED_ROW} AS source`], after('lock_name')),
        ...stateRows(
          population,
          [],
          after("concat(service_name, '/', service_key)"),
        ),
      ].join('\n      UNION ALL\n      ')}
    )
    GROUP BY lock_name, scope
    HAVING ${hasRowsFrom(stateSources(population).map((_, index) => stateFilterBit(index)))}`;
}
