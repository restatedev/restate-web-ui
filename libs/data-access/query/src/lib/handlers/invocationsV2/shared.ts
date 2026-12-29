import type {
  FilterItem,
  components,
} from '@restate/data-access-admin-api-spec';
import {
  INVOCATION_SUMMARY_STAGES as SHARED_INVOCATION_SUMMARY_STAGES,
  normalizeInvocationStatus,
} from '@restate/data-access-admin-api-spec';
import { resolveRelativeTime } from '@restate/util-humantime';
import {
  INVOCATION_STATUSES,
  type InvocationStatus,
} from '../../invocationStatuses.js';
import {
  getInvocationListField,
  getInvocationListFilterColumns,
  isInvocationListFieldAvailableOnTable,
  type InvocationListTable,
} from './invocationListFields.js';

export { INVOCATION_STATUSES } from '../../invocationStatuses.js';

export const INVOCATIONS_V2_LIMIT = 250;
export const DEFAULT_SAMPLE_SIZE = 50_000;
export const MAX_SAMPLE_SIZE = 1_000_000;
export const VQUEUE_SERVICE_QUEUE_LIMIT = 100_000;
export const INVOCATION_STATUS_SEMI_JOIN_LIMIT = 100_000;

export type InvocationStatusV2 = InvocationStatus;
export const STATUSES_RESOLVED_FROM_VQUEUE = new Set<InvocationStatusV2>([
  'running',
  'backing-off',
  'ready',
  'yielded',
]);
export type InvocationSummaryStageV2 =
  components['schemas']['InvocationSummaryStageV2'];
export const INVOCATION_SUMMARY_STAGES: InvocationSummaryStageV2[] = [
  ...SHARED_INVOCATION_SUMMARY_STAGES,
];
export type InvocationFilterV2 =
  components['schemas']['InvocationV2FilterItem'];
export type InvocationSortV2 = components['schemas']['InvocationV2Sort'];
export type InvocationModeV2 = components['schemas']['InvocationQueryModeV2'];
export type InvocationListCursorV2 =
  components['schemas']['InvocationListCursorV2'];

export type ResolvedInvocationModeV2 =
  | { type: 'exact' }
  | { type: 'sampled'; sampleSize: number };

export function badRequest(message: string): Response {
  return Response.json({ message }, { status: 400 });
}

function hasFilter(
  filters: InvocationFilterV2[],
  field: string,
  ...operations: string[]
) {
  return filters.some(
    (filter) => filter.field === field && operations.includes(filter.operation),
  );
}

export function namesScope(filters: InvocationFilterV2[]) {
  return hasFilter(filters, 'scope', 'EQUALS', 'IN');
}

export function namesObject(filters: InvocationFilterV2[]) {
  return (
    hasFilter(filters, 'target_service_key', 'EQUALS', 'IN') &&
    (namesScope(filters) || hasFilter(filters, 'scope', 'IS', 'IS NULL'))
  );
}

export function resolveInvocationModeV2(
  mode?: InvocationModeV2,
  filters: InvocationFilterV2[] = [],
): {
  mode?: ResolvedInvocationModeV2;
  error?: string;
} {
  if (!mode || mode.type === 'exact') {
    return { mode: { type: 'exact' } };
  }
  const sampleSize = mode.sampleSize ?? DEFAULT_SAMPLE_SIZE;
  if (!Number.isInteger(sampleSize) || sampleSize < 1) {
    return { error: 'mode.sampleSize must be a positive integer' };
  }
  if (sampleSize > MAX_SAMPLE_SIZE) {
    return {
      error: `mode.sampleSize must be at most ${MAX_SAMPLE_SIZE}`,
    };
  }
  return {
    mode:
      namesObject(filters) &&
      filters.every(({ field }) =>
        isInvocationListFieldAvailableOnTable(field, 'sys_invocation_status'),
      )
        ? { type: 'exact' }
        : { type: 'sampled', sampleSize },
  };
}

export function validateInvocationFiltersV2(
  filters: InvocationFilterV2[],
): string | undefined {
  for (const filter of filters as FilterItem[]) {
    const field = getInvocationListField(filter.field);
    if (!field?.filter) {
      return `Unsupported invocation filter field: ${filter.field}`;
    }
    if (filter.field === 'num_errors' && filter.type !== 'NUMBER') {
      return 'num_errors must use a NUMBER filter';
    }
    if (filter.type === 'NUMBER' && !Number.isFinite(filter.value)) {
      return `${filter.field} needs a number`;
    }
    if (
      filter.field === 'id' &&
      !(
        (filter.type === 'STRING' &&
          filter.operation === 'EQUALS' &&
          typeof filter.value === 'string') ||
        (filter.type === 'STRING_LIST' && filter.operation === 'IN')
      )
    ) {
      return 'id supports only STRING EQUALS or STRING_LIST IN filters';
    }
    if (
      filter.field === 'id' &&
      filter.type === 'STRING_LIST' &&
      filter.value.length > INVOCATIONS_V2_LIMIT
    ) {
      return `id filters support at most ${INVOCATIONS_V2_LIMIT} values`;
    }
    if (filter.field === 'status') {
      if (filter.type !== 'STRING' && filter.type !== 'STRING_LIST') {
        return 'status must use a STRING or STRING_LIST filter';
      }
      if (
        !['EQUALS', 'NOT_EQUALS', 'IN', 'NOT_IN'].includes(filter.operation)
      ) {
        return `Unsupported status operation: ${filter.operation}`;
      }
      const values =
        filter.type === 'STRING_LIST' ? filter.value : [filter.value];
      const invalidStatusIndex = values.findIndex(
        (value) =>
          typeof value !== 'string' ||
          !INVOCATION_STATUSES.includes(value as InvocationStatusV2),
      );
      if (invalidStatusIndex !== -1) {
        return `Unknown invocation status: ${String(values[invalidStatusIndex])}`;
      }
    }
  }
  return undefined;
}

export function normalizeInvocationStatusFilters<
  Filter extends InvocationFilterV2 | FilterItem,
>(filters: Filter[]): Filter[] {
  return filters.map((filter) => {
    const item = filter as FilterItem;
    if (item.field !== 'status') return filter;
    if (item.type === 'STRING_LIST') {
      return { ...filter, value: item.value.map(normalizeInvocationStatus) };
    }
    if (item.type === 'STRING' && typeof item.value === 'string') {
      return { ...filter, value: normalizeInvocationStatus(item.value) };
    }
    return filter;
  });
}

export function validateInvocationSortV2(
  sort?: InvocationSortV2,
): string | undefined {
  if (!sort) return undefined;
  if (!getInvocationListField(sort.field)?.sort) {
    return `Unsupported invocation sort field: ${sort.field}`;
  }
  if (sort.order !== 'ASC' && sort.order !== 'DESC') {
    return 'sort.order must be ASC or DESC';
  }
  return undefined;
}

export function validateInvocationCursorV2(
  after: InvocationListCursorV2 | undefined,
  sort: InvocationSortV2 | undefined,
  mode: ResolvedInvocationModeV2,
): string | undefined {
  if (!after) return undefined;
  if (!sort || mode.type !== 'exact') {
    return 'after requires a sort and exact mode';
  }
  if (Number.isNaN(Date.parse(after.value))) {
    return 'after.value must be a timestamp';
  }
  return undefined;
}

export function sortBoundClauses(
  { sort, after }: { sort?: InvocationSortV2; after?: InvocationListCursorV2 },
  column: string | undefined,
): string[] {
  if (!sort || !after || !column) return [];
  return [
    `${column} ${sort.order === 'ASC' ? '>=' : '<='} ${sqlString(after.value)}`,
  ];
}

export function validateInvocationFieldsForServer(
  filters: InvocationFilterV2[],
  sort: InvocationSortV2 | undefined,
  tables: readonly InvocationListTable[],
): string | undefined {
  const unavailableFilter = filters.find((filter) =>
    tables.every(
      (table) => !isInvocationListFieldAvailableOnTable(filter.field, table),
    ),
  );
  if (unavailableFilter) {
    return `${unavailableFilter.field} is not available on this Restate server`;
  }
  if (
    sort &&
    tables.every(
      (table) => !isInvocationListFieldAvailableOnTable(sort.field, table),
    )
  ) {
    return `${sort.field} is not available on this Restate server`;
  }
  return undefined;
}

export function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function sqlStringList(values: string[]): string {
  return values.map(sqlString).join(', ');
}

const FIELDS_THAT_ALWAYS_HAVE_A_VALUE = new Set([
  'target_service_name',
  'target_service_ty',
  'target_handler_name',
  'invoked_by',
  'stage',
]);

function orIsNull(clause: string, filter: FilterItem, column: string) {
  return FIELDS_THAT_ALWAYS_HAVE_A_VALUE.has(filter.field)
    ? clause
    : `(${clause} OR ${column} IS NULL)`;
}

export function listFilterClause(
  filter: FilterItem,
  table: InvocationListTable,
  alias: string,
  features?: ReadonlySet<string>,
): string | undefined {
  const columns = getInvocationListFilterColumns(
    filter.field,
    table,
    features,
  ).map((column) => `${alias}.${column}`);
  if (columns.length === 0) return undefined;
  return filterToSql(
    filter,
    columns.length > 1 ? `COALESCE(${columns.join(', ')})` : `${columns[0]}`,
  );
}

export function filterToSql(
  filter: FilterItem,
  column: string,
): string | undefined {
  if (filter.type === 'STRING') {
    switch (filter.operation) {
      case 'EQUALS':
        return `${column} = ${sqlString(filter.value ?? '')}`;
      case 'NOT_EQUALS':
        return orIsNull(
          `${column} != ${sqlString(filter.value ?? '')}`,
          filter,
          column,
        );
      case 'CONTAINS':
        return `${column} LIKE ${sqlString(`%${filter.value ?? ''}%`)}`;
      case 'NOT_CONTAINS':
        return orIsNull(
          `${column} NOT LIKE ${sqlString(`%${filter.value ?? ''}%`)}`,
          filter,
          column,
        );
      case 'IS NULL':
        return `${column} IS NULL`;
      case 'IS NOT NULL':
        return `${column} IS NOT NULL`;
    }
  }
  if (filter.type === 'STRING_LIST') {
    if (filter.value.length === 0) {
      return filter.operation === 'IN' ? 'FALSE' : 'TRUE';
    }
    const values = sqlStringList(filter.value);
    return filter.operation === 'IN'
      ? `${column} IN (${values})`
      : orIsNull(`${column} NOT IN (${values})`, filter, column);
  }
  if (filter.type === 'NUMBER') {
    const operator = {
      EQUALS: '=',
      NOT_EQUALS: '!=',
      GREATER_THAN: '>',
      LESS_THAN: '<',
      GREATER_THAN_OR_EQUAL: '>=',
      LESS_THAN_OR_EQUAL: '<=',
    }[filter.operation];
    return operator ? `${column} ${operator} ${filter.value}` : undefined;
  }
  if (filter.type === 'DATE') {
    if (
      filter.operation === 'BETWEEN' &&
      filter.value &&
      typeof filter.value === 'object'
    ) {
      return `(${column} >= ${sqlString(resolveRelativeTime(filter.value.start))} AND ${column} < ${sqlString(resolveRelativeTime(filter.value.end))})`;
    }
    if (typeof filter.value === 'string') {
      return `${column} ${filter.operation === 'AFTER' ? '>' : '<'} ${sqlString(resolveRelativeTime(filter.value))}`;
    }
  }
  if (filter.type === 'NULL') {
    return `${column} IS ${filter.operation === 'IS_NOT' ? 'NOT ' : ''}NULL`;
  }
  return undefined;
}
