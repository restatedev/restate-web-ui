import type { components } from '@restate/data-access-admin-api-spec';
import { limitPage, limitPageSize } from './limitPagination.js';
import { quoteSqlString, type QueryContext } from './shared.js';
import { quoteSqlContainsPattern } from './structuredStringFilters.js';
import {
  parseVqueueBlockedResource,
  parseVqueueSchedulingStatus,
} from './vqueueScheduler.js';
import { usesIndexesV1, usesQueryEngineV2 } from '../uiFeatures.js';
import { BUSY_VQUEUE, selectFromIndex } from './indexes/index.js';

const VQUEUE_COLUMNS =
  'id, queue_is_paused, service_name, scope, limit_key, lock_name, last_enqueued_at, last_start_at, last_attempt_at, last_finish_at, avg_queue_duration, avg_inbox_duration, avg_run_duration, avg_suspension_duration, avg_end_to_end_duration, avg_blocked_on_concurrency_rules, avg_blocked_on_invoker_concurrency, avg_blocked_on_invoker_throttling, avg_blocked_on_lock, num_inbox, num_running, num_suspended, num_paused, num_finished';
const VQUEUE_LIST_LIMIT = 250;
const RECENT_VQUEUE_INTERVAL = "INTERVAL '24 hours'";

type ListVQueuesRequestBody = components['schemas']['ListVQueuesRequestBody'];
type ListVQueuesResponse = components['schemas']['ListVQueuesResponse'];
type VQueueMetaRow = components['schemas']['VQueueMetaRow'];
type VQueueSchedulerState = components['schemas']['VQueueSchedulerState'];
type VQueueSort = components['schemas']['VQueueSort'];
type VQueueFilterItem = components['schemas']['VQueueFilterItem'];
type VQueueExactStringFilterItem =
  components['schemas']['VQueueExactStringFilterItem'];

interface SchedulerRow {
  id?: unknown;
  status?: unknown;
  blocked_on?: unknown;
  blocked_on_json?: unknown;
  head_entry_id?: unknown;
  scheduled_at?: unknown;
  invoker_concurrency_block_duration?: unknown;
  throttling_rules_block_duration?: unknown;
  invoker_throttling_block_duration?: unknown;
  invoker_memory_block_duration?: unknown;
  concurrency_rules_block_duration?: unknown;
  lock_block_duration?: unknown;
  deployment_concurrency_block_duration?: unknown;
}

interface VQueueWorkloadRow {
  id?: unknown;
}

const SORT_FIELDS = new Set<VQueueSort['field']>([
  'id',
  'service',
  'scope',
  'limitKey',
  'lockName',
  'inbox',
  'running',
  'suspended',
  'paused',
  'finished',
  'unfinished',
  'lastActivity',
]);
const SORT_ORDERS = new Set<VQueueSort['order']>(['ASC', 'DESC']);
const BUSIEST_FIRST: VQueueSort = { field: 'unfinished', order: 'DESC' };

const stringColumn = (column: string) => `COALESCE(${column}, '')`;
const numberColumn = (column: string) => `COALESCE(${column}, 0)`;
const unfinishedColumns = [
  'num_inbox',
  'num_running',
  'num_suspended',
  'num_paused',
];
const unfinishedExpression = unfinishedColumns.map(numberColumn).join(' + ');
const lastActivityExpression =
  'GREATEST(last_enqueued_at, last_start_at, last_attempt_at, last_finish_at)';

const STRING_FIELDS: Record<string, string> = {
  id: 'id',
  service: 'service_name',
  scope: 'scope',
  limitKey: 'limit_key',
  lockName: 'lock_name',
};

const STRING_OPERATIONS: Record<string, ReadonlySet<string>> = {
  id: new Set(['EQUALS']),
  service: new Set(['EQUALS']),
  serviceKey: new Set(['EQUALS']),
  scope: new Set(['EQUALS', 'CONTAINS']),
  limitKey: new Set(['EQUALS', 'CONTAINS']),
  l1: new Set(['EQUALS']),
  l2: new Set(['EQUALS']),
};

function sortExpression(field: VQueueSort['field']) {
  switch (field) {
    case 'id':
      return 'id';
    case 'service':
      return stringColumn('service_name');
    case 'scope':
      return stringColumn('scope');
    case 'limitKey':
      return stringColumn('limit_key');
    case 'lockName':
      return stringColumn('lock_name');
    case 'inbox':
      return numberColumn('num_inbox');
    case 'running':
      return numberColumn('num_running');
    case 'suspended':
      return numberColumn('num_suspended');
    case 'paused':
      return numberColumn('num_paused');
    case 'finished':
      return numberColumn('num_finished');
    case 'unfinished':
      return `(${unfinishedExpression})`;
    case 'lastActivity':
      return lastActivityExpression;
  }
}

function orderBy(sort: VQueueSort, expression = sortExpression(sort.field)) {
  const field = sort.field;
  const direction = sort.order;
  if (field === 'id') return `id ${direction}`;
  const order = [
    `${expression} ${direction}${
      field === 'lastActivity' ? ' NULLS LAST' : ''
    }`,
  ];
  if (field === 'scope') {
    order.push(`${stringColumn('limit_key')} ${direction}`);
  }
  if (field !== 'unfinished') order.push(`(${unfinishedExpression}) DESC`);
  if (field !== 'lastActivity') {
    order.push(`${lastActivityExpression} DESC NULLS LAST`);
  }
  if (field !== 'service') order.push(`${stringColumn('service_name')} ASC`);
  order.push('id ASC');
  return order.join(', ');
}

function filterError(filter: VQueueFilterItem, reason: string): never {
  throw new Error(`Unsupported filter for ${filter.field}: ${reason}`);
}

function stringValue(filter: VQueueFilterItem, value: unknown) {
  if (typeof value !== 'string') filterError(filter, 'expected a string value');
  return value;
}

function stringPredicate(
  filter: VQueueFilterItem,
  expression: string,
  operation: unknown,
  value: unknown,
) {
  const supportedOperations = STRING_OPERATIONS[filter.field];
  if (supportedOperations && !supportedOperations.has(String(operation))) {
    return filterError(
      filter,
      `unsupported STRING operation ${String(operation)}`,
    );
  }
  if (operation === 'IS NULL') return `${expression} IS NULL`;
  if (operation === 'IS NOT NULL') return `${expression} IS NOT NULL`;
  const string = stringValue(filter, value);
  switch (operation) {
    case 'EQUALS':
      return `${expression} = ${quoteSqlString(string)}`;
    case 'NOT_EQUALS':
      return `${expression} <> ${quoteSqlString(string)}`;
    case 'CONTAINS':
      return `${expression} ILIKE ${quoteSqlContainsPattern(string)}`;
    case 'NOT_CONTAINS':
      return `${expression} NOT ILIKE ${quoteSqlContainsPattern(string)}`;
    default:
      return filterError(filter, `unsupported STRING operation ${operation}`);
  }
}

function limitKeySegmentPredicate(
  filter: VQueueFilterItem,
  operation: unknown,
  value: unknown,
) {
  if (operation !== 'EQUALS') {
    return filterError(
      filter,
      `unsupported STRING operation ${String(operation)}`,
    );
  }
  const string = stringValue(filter, value);
  if (!string || string.includes('/')) {
    return filterError(filter, 'expected one limit-key segment');
  }
  if (filter.field === 'l1') {
    return `(limit_key = ${quoteSqlString(string)} OR starts_with(limit_key, ${quoteSqlString(`${string}/`)}))`;
  }
  return `ends_with(limit_key, ${quoteSqlString(`/${string}`)})`;
}

function serviceKeyPredicate(
  filter: VQueueFilterItem,
  operation: unknown,
  value: unknown,
) {
  if (operation !== 'EQUALS') {
    return filterError(
      filter,
      `unsupported STRING operation ${String(operation)}`,
    );
  }
  const string = stringValue(filter, value);
  return `SUBSTR(lock_name, CHAR_LENGTH(service_name) + 2) = ${quoteSqlString(string)}`;
}

function stringListPredicate(
  filter: VQueueFilterItem,
  operation: unknown,
  value: unknown,
) {
  const expression = STRING_FIELDS[filter.field];
  if (!expression) filterError(filter, 'unsupported STRING_LIST field');
  if (operation !== 'IN' && operation !== 'NOT_IN') {
    filterError(filter, `unsupported STRING_LIST operation ${operation}`);
  }
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((item) => typeof item !== 'string')
  ) {
    filterError(filter, 'expected a non-empty string array');
  }
  const values = value.map((item) => quoteSqlString(item)).join(', ');
  return `${expression} ${operation === 'IN' ? 'IN' : 'NOT IN'} (${values})`;
}

function nullPredicate(filter: VQueueFilterItem, operation: unknown) {
  const expression = STRING_FIELDS[filter.field];
  if (!expression) filterError(filter, 'unsupported NULL field');
  if (operation !== 'IS' && operation !== 'IS_NOT') {
    filterError(filter, `unsupported NULL operation ${operation}`);
  }
  return `${expression} IS${operation === 'IS_NOT' ? ' NOT' : ''} NULL`;
}

function filterPredicate(filter: VQueueFilterItem) {
  const { operation, value } = filter as VQueueFilterItem & {
    operation?: unknown;
    value?: unknown;
  };
  if (filter.field !== 'lockName' && filter.type !== 'STRING') {
    return filterError(filter, 'expected a STRING filter');
  }
  switch (filter.type) {
    case 'STRING': {
      if (filter.field === 'l1' || filter.field === 'l2') {
        return limitKeySegmentPredicate(filter, operation, value);
      }
      if (filter.field === 'serviceKey') {
        return serviceKeyPredicate(filter, operation, value);
      }
      const expression = STRING_FIELDS[filter.field];
      if (!expression) filterError(filter, 'unsupported STRING field');
      return stringPredicate(filter, expression, operation, value);
    }
    case 'STRING_LIST':
      return stringListPredicate(filter, operation, value);
    case 'NULL':
      return nullPredicate(filter, operation);
    default:
      throw new Error('Unsupported filter type');
  }
}

function isExactStringFilter(
  filter: VQueueFilterItem,
  field: VQueueExactStringFilterItem['field'],
): filter is VQueueExactStringFilterItem {
  return (
    filter.field === field &&
    filter.type === 'STRING' &&
    filter.operation === 'EQUALS' &&
    'value' in filter &&
    typeof filter.value === 'string'
  );
}

function combineExactServiceKeyFilters(filters: VQueueFilterItem[]) {
  const serviceFilters = filters.filter((filter) =>
    isExactStringFilter(filter, 'service'),
  );
  const serviceKeyFilters = filters.filter((filter) =>
    isExactStringFilter(filter, 'serviceKey'),
  );
  const serviceFilter = serviceFilters[0];
  const serviceKeyFilter = serviceKeyFilters[0];
  if (
    serviceFilters.length !== 1 ||
    serviceKeyFilters.length !== 1 ||
    !serviceFilter ||
    !serviceKeyFilter
  ) {
    return filters;
  }

  const firstIndex = Math.min(
    filters.indexOf(serviceFilter),
    filters.indexOf(serviceKeyFilter),
  );
  return filters.flatMap((filter, index) => {
    if (index === firstIndex) {
      return [
        {
          field: 'lockName',
          type: 'STRING',
          operation: 'EQUALS',
          value: `${serviceFilter.value}/${serviceKeyFilter.value}`,
        } satisfies VQueueFilterItem,
      ];
    }
    return filter === serviceFilter || filter === serviceKeyFilter
      ? []
      : [filter];
  });
}

function whereClause(filters: unknown) {
  if (filters === undefined) return { clause: '' };
  if (!Array.isArray(filters)) {
    return { clause: '', error: 'Filters must be an array' };
  }
  if (!filters.length) return { clause: '' };
  try {
    const predicates = combineExactServiceKeyFilters(
      filters as VQueueFilterItem[],
    ).map(filterPredicate);
    return { clause: `\n    WHERE ${predicates.join(' AND ')}` };
  } catch (error) {
    return {
      clause: '',
      error: error instanceof Error ? error.message : 'Unsupported filter',
    };
  }
}

function busyVqueuesQuery(limit: number) {
  const workload = unfinishedColumns.join(' + ');
  return `WITH busy AS (
    SELECT id, ${workload} AS workload
    FROM sys_vqueue_meta
    WHERE (${workload}) > 0
    ORDER BY workload DESC
    LIMIT ${limit}
)
SELECT ${VQUEUE_COLUMNS}
FROM sys_vqueue_meta
JOIN busy USING (id)
ORDER BY ${orderBy(BUSIEST_FIRST, 'busy.workload')}`;
}

function workloadDiscoveryQuery(limit: number) {
  return `SELECT id, COUNT(*) AS workload
    FROM sys_vqueues
    WHERE stage IN ('inbox', 'running', 'suspended', 'paused')
    GROUP BY id
    ORDER BY workload DESC
    LIMIT ${limit}`;
}

function metadataByIdsQuery(ids: string[], ordered = true) {
  const order = ordered ? `\n    ORDER BY ${orderBy(BUSIEST_FIRST)}` : '';
  return `SELECT ${VQUEUE_COLUMNS}
    FROM sys_vqueue_meta
    WHERE id IN (${ids.map(quoteSqlString).join(', ')})${order}`;
}

async function listBusyVqueues(context: QueryContext, limit: number) {
  if (usesQueryEngineV2(context)) {
    const rows = (
      await context.query(busyVqueuesQuery(limit), 'vqueues/workload-discovery')
    ).rows as VQueueMetaRow[];
    return { rows, ids: rows.map((row) => row.id) };
  }

  const discovery = await context.query(
    workloadDiscoveryQuery(limit),
    'vqueues/workload-discovery',
  );
  const ids = (discovery.rows as VQueueWorkloadRow[]).flatMap((row) => {
    const id = optionalString(row.id);
    return id ? [id] : [];
  });
  const rows = ids.length
    ? ((await context.query(metadataByIdsQuery(ids), 'vqueues/metadata-by-ids'))
        .rows as VQueueMetaRow[])
    : [];
  return { rows, ids };
}

async function listVqueuesFromBusyIndex(context: QueryContext, limit: number) {
  const ids = (
    await selectFromIndex(context, BUSY_VQUEUE, {
      columns: ['vqueue_id'],
      sorted: true,
      limit,
      id: 'indexes/busy-vqueues',
    })
  ).map(({ vqueue_id }) => vqueue_id);
  if (!ids.length) return [];
  const rows = (
    await context.query(
      metadataByIdsQuery(ids, false),
      'vqueues/metadata-by-ids',
    )
  ).rows as VQueueMetaRow[];
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = rowsById.get(id);
    return row ? [row] : [];
  });
}

function landingTopUpQuery(limit: number) {
  return `SELECT ${VQUEUE_COLUMNS}
    FROM sys_vqueue_meta
    WHERE (${unfinishedExpression}) = 0
      AND (queue_is_paused = true
        OR ${lastActivityExpression} > now() - ${RECENT_VQUEUE_INTERVAL})
    LIMIT ${limit}`;
}

function schedulerQuery(vqueueIds: string[]) {
  return `SELECT
  id,
  status,
  blocked_on,
  blocked_on_json,
  head_entry_id,
  scheduled_at,
  invoker_concurrency_block_duration,
  throttling_rules_block_duration,
  invoker_throttling_block_duration,
  invoker_memory_block_duration,
  concurrency_rules_block_duration,
  lock_block_duration,
  deployment_concurrency_block_duration
FROM sys_scheduler
WHERE id IN (${vqueueIds.map(quoteSqlString).join(', ')})`;
}

function optionalString(value: unknown) {
  return value === null || value === undefined || value === ''
    ? undefined
    : String(value);
}

const BLOCK_DURATION_FIELDS: Record<string, keyof SchedulerRow> = {
  lock: 'lock_block_duration',
  'invoker-concurrency': 'invoker_concurrency_block_duration',
  invoker_concurrency: 'invoker_concurrency_block_duration',
  'invoker-throttling': 'invoker_throttling_block_duration',
  invoker_throttling: 'invoker_throttling_block_duration',
  'invoker-memory': 'invoker_memory_block_duration',
  invoker_memory: 'invoker_memory_block_duration',
  'deployment-concurrency': 'deployment_concurrency_block_duration',
  deployment_concurrency: 'deployment_concurrency_block_duration',
  'limit-key-concurrency': 'concurrency_rules_block_duration',
  concurrency_rules: 'concurrency_rules_block_duration',
  throttling_rules: 'throttling_rules_block_duration',
};

function schedulerState(row: SchedulerRow): VQueueSchedulerState | undefined {
  const status = parseVqueueSchedulingStatus(optionalString(row.status));
  if (!status) return undefined;
  const headEntryId = optionalString(row.head_entry_id);
  const scheduledAt = optionalString(row.scheduled_at);
  const blockedOn = optionalString(row.blocked_on);
  const blockedResource = parseVqueueBlockedResource(row.blocked_on_json);
  const durationField =
    BLOCK_DURATION_FIELDS[blockedResource?.resource ?? ''] ??
    BLOCK_DURATION_FIELDS[blockedOn ?? ''];
  const blockedDuration = durationField
    ? optionalString(row[durationField])
    : undefined;
  return {
    status,
    ...(headEntryId && { headEntryId }),
    ...(scheduledAt && { scheduledAt }),
    ...(blockedOn && { blockedOn }),
    ...(blockedResource && { blockedResource }),
    ...(blockedDuration && { blockedDuration }),
  };
}

export async function listVqueues(
  this: QueryContext,
  args: ListVQueuesRequestBody = {},
) {
  if (args.sort && !SORT_FIELDS.has(args.sort.field)) {
    return new Response('Unsupported sort field', { status: 400 });
  }
  if (args.sort && !SORT_ORDERS.has(args.sort.order)) {
    return new Response('Unsupported sort order', { status: 400 });
  }
  if (
    args.after !== undefined &&
    (args.sort?.field !== 'id' || typeof args.after !== 'string' || !args.after)
  ) {
    return new Response(
      'VQueue continuation requires an ID and sorting by ID',
      { status: 400 },
    );
  }
  const filters = whereClause(args.filters);
  if (filters.error) {
    return new Response(filters.error, { status: 400 });
  }
  const limit = Math.min(limitPageSize(args.limit), VQUEUE_LIST_LIMIT);
  const hasFilters = Array.isArray(args.filters) && args.filters.length > 0;
  const sortsByUnfinished =
    !args.sort ||
    (args.sort.field === 'unfinished' && args.sort.order === 'DESC');
  let rows: VQueueMetaRow[];
  if (!hasFilters && sortsByUnfinished && usesIndexesV1(this)) {
    rows = await listVqueuesFromBusyIndex(this, limit + 1);
  } else if (!args.sort && !hasFilters) {
    const { rows: hydrated, ids } = await listBusyVqueues(this, limit + 1);
    if (ids.length < limit + 1) {
      const topUp = (
        await this.query(
          landingTopUpQuery(limit + 1 - ids.length),
          'vqueues/landing-top-up',
        )
      ).rows as VQueueMetaRow[];
      const discoveredIds = new Set(ids);
      rows = [
        ...hydrated,
        ...topUp.filter((row) => !discoveredIds.has(row.id)),
      ];
    } else {
      rows = hydrated;
    }
  } else {
    const cursor =
      args.after !== undefined
        ? `${filters.clause ? ' AND' : '\n    WHERE'} id ${args.sort?.order === 'DESC' ? '<' : '>'} ${quoteSqlString(args.after)}`
        : '';
    const order = args.sort ? `\n    ORDER BY ${orderBy(args.sort)}` : '';
    rows = (
      await this.query(
        `SELECT ${VQUEUE_COLUMNS}
    FROM sys_vqueue_meta${filters.clause}${cursor}${order}
    LIMIT ${limit + 1}`,
        'vqueues/list-page',
      )
    ).rows as VQueueMetaRow[];
  }
  const page = limitPage(rows, limit);
  if (page.items.length === 0) {
    const response: ListVQueuesResponse = {
      vqueues: [],
      hasMore: page.hasMore,
    };
    return Response.json(response);
  }
  const schedulerRows = await this.query(
    schedulerQuery(page.items.map((row) => row.id)),
    'vqueues/scheduler-states',
  );
  const schedulerById = new Map(
    (schedulerRows.rows as SchedulerRow[]).flatMap((row) => {
      const id = optionalString(row.id);
      const scheduler = schedulerState(row);
      return id && scheduler ? [[id, scheduler] as const] : [];
    }),
  );
  const response: ListVQueuesResponse = {
    vqueues: page.items.map((row) => {
      const scheduler = schedulerById.get(row.id);
      return scheduler ? { ...row, scheduler } : row;
    }),
    hasMore: page.hasMore,
    ...(page.hasMore &&
      args.sort?.field === 'id' && { next: page.items.at(-1)?.id }),
  };
  return Response.json(response);
}
