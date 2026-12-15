import type { FilterItem } from '@restate/data-access-admin-api-spec';
import { usesInvocationStageColumns } from '../../../uiFeatures.js';
import {
  getInvocationListFieldOnTable,
  INVOCATION_LIST_FIELDS,
  type InvocationListField,
} from '../invocationListFields.js';
import {
  filterToSql,
  sqlStringList,
  type InvocationFilterV2,
} from '../shared.js';
import {
  INVOCATION_STATUS_DEFINITIONS,
  INVOCATION_STATUSES,
  TERMINAL_INVOCATION_STATUSES,
  type InvocationStatus,
} from '../../../invocationStatuses.js';

type InvocationFilterSource =
  | { type: 'invocation'; alias: string }
  | {
      type: 'invocation-status';
      alias: string;
      stateAlias: string;
    };

type InvocationColumnSource = Pick<InvocationFilterSource, 'type' | 'alias'>;

const KILLED_FAILURES = ['[409] killed'];
const CANCELLED_FAILURES = ['[409] canceled', '[409] cancelled'];

function statusValues(filter: FilterItem): string[] {
  if (filter.type === 'STRING_LIST') return filter.value;
  if (filter.type === 'STRING' && filter.value !== undefined) {
    return [filter.value];
  }
  return [];
}

function terminalStatusClause(status: string, alias: string): string {
  const completed = `${alias}.status = 'completed'`;
  const failed = `${alias}.completion_result = 'failure'`;
  const normalizedFailure = `LOWER(${alias}.completion_failure)`;

  switch (status) {
    case 'succeeded':
      return `(${completed} AND ${alias}.completion_result = 'success')`;
    case 'killed':
      return `(${completed} AND ${failed} AND ${normalizedFailure} IN (${sqlStringList(KILLED_FAILURES)}))`;
    case 'cancelled':
      return `(${completed} AND ${failed} AND ${normalizedFailure} IN (${sqlStringList(CANCELLED_FAILURES)}))`;
    default:
      return `(${completed} AND ${failed} AND COALESCE(${normalizedFailure}, '') NOT IN (${sqlStringList([...KILLED_FAILURES, ...CANCELLED_FAILURES])}))`;
  }
}

function statusClause(status: string, source: InvocationFilterSource): string {
  if (
    TERMINAL_INVOCATION_STATUSES.includes(
      status as (typeof TERMINAL_INVOCATION_STATUSES)[number],
    )
  ) {
    return terminalStatusClause(status, source.alias);
  }

  if (source.type === 'invocation') {
    return status === 'new'
      ? `${source.alias}.status IN (${sqlStringList(['pending', 'new'])})`
      : `${source.alias}.status = '${status}'`;
  }

  switch (status) {
    case 'new':
      return `${source.alias}.status = 'inboxed'`;
    case 'running':
      return `${source.alias}.status = 'invoked' AND ${source.stateAlias}.in_flight`;
    case 'backing-off':
      return `${source.alias}.status = 'invoked' AND ${source.stateAlias}.in_flight IS NOT TRUE AND ${source.stateAlias}.retry_count > 0`;
    case 'ready':
      return `${source.alias}.status = 'invoked' AND ${source.stateAlias}.in_flight IS NOT TRUE AND COALESCE(${source.stateAlias}.retry_count, 0) = 0`;
    default:
      return `${source.alias}.status = '${INVOCATION_STATUS_DEFINITIONS[status as InvocationStatus]?.sysInvocationStatus ?? status}'`;
  }
}

function durableStatusClause(status: InvocationStatus, alias: string) {
  if (
    TERMINAL_INVOCATION_STATUSES.includes(
      status as (typeof TERMINAL_INVOCATION_STATUSES)[number],
    )
  ) {
    return terminalStatusClause(status, alias);
  }
  const storedStatus =
    INVOCATION_STATUS_DEFINITIONS[status].sysInvocationStatus;
  return storedStatus ? `${alias}.status = '${storedStatus}'` : 'FALSE';
}

const NON_TERMINAL_INVOCATION_STATUSES = INVOCATION_STATUSES.filter(
  (status) => !TERMINAL_INVOCATION_STATUSES.includes(status),
);

function selectsExactly(
  statuses: readonly InvocationStatus[],
  expected: readonly InvocationStatus[],
) {
  const selected = new Set(statuses);
  return (
    selected.size === expected.length &&
    expected.every((status) => selected.has(status))
  );
}

/** Returns the exact durable-status predicate for one status-class branch. */
export function invocationStatusPredicate(
  statuses: readonly InvocationStatus[],
  alias: string,
  features: ReadonlySet<string> = new Set(),
): string {
  if (usesInvocationStageColumns({ features })) {
    if (selectsExactly(statuses, NON_TERMINAL_INVOCATION_STATUSES)) {
      return `NOT ${alias}.completed`;
    }
    if (selectsExactly(statuses, TERMINAL_INVOCATION_STATUSES)) {
      return `${alias}.completed`;
    }
    return statuses.length === 0
      ? 'FALSE'
      : `${alias}.effective_status IN (${sqlStringList([...new Set(statuses)])})`;
  }
  if (selectsExactly(statuses, NON_TERMINAL_INVOCATION_STATUSES)) {
    return `${alias}.status != 'completed'`;
  }
  const clauses = statuses.map((status) => durableStatusClause(status, alias));
  return clauses.length === 1
    ? (clauses[0] ?? 'FALSE')
    : `(${clauses.join(' OR ')})`;
}

export function invocationStatusPredicateColumns(
  statuses: readonly InvocationStatus[],
  features: ReadonlySet<string> = new Set(),
): string[] {
  if (statuses.length === 0) return [];
  if (usesInvocationStageColumns({ features })) {
    return selectsExactly(statuses, NON_TERMINAL_INVOCATION_STATUSES) ||
      selectsExactly(statuses, TERMINAL_INVOCATION_STATUSES)
      ? ['completed']
      : ['effective_status'];
  }
  const statusColumns =
    INVOCATION_LIST_FIELDS.status.tables.sys_invocation_status;
  const columns: string[] = [statusColumns.column];
  if (
    statuses.some((status) => TERMINAL_INVOCATION_STATUSES.includes(status))
  ) {
    columns.push(statusColumns.supportingColumns.completionResult);
  }
  if (
    statuses.some((status) =>
      ['failed', 'cancelled', 'killed'].includes(status),
    )
  ) {
    columns.push(statusColumns.supportingColumns.completionFailure);
  }
  return columns;
}

export function statusFilterClause(
  filter: FilterItem,
  source: InvocationFilterSource,
): string {
  const values = statusValues(filter);
  const isPositive = filter.operation === 'EQUALS' || filter.operation === 'IN';
  if (values.length === 0) return isPositive ? 'FALSE' : 'TRUE';
  if (isPositive) {
    return `(${values.map((status) => `(${statusClause(status, source)})`).join(' OR ')})`;
  }
  return `(${values.map((status) => `((${statusClause(status, source)}) IS NOT TRUE)`).join(' AND ')})`;
}

function rawStatusPrefilter(
  filter: FilterItem,
  alias: string,
): string | undefined {
  const selected = new Set(statusValues(filter));
  if (filter.operation === 'EQUALS' || filter.operation === 'IN') {
    const rawStatuses = [
      ...new Set(
        [...selected]
          .map(
            (status) =>
              INVOCATION_STATUS_DEFINITIONS[status as InvocationStatus]
                ?.sysInvocationStatus,
          )
          .filter((status): status is string => Boolean(status)),
      ),
    ];
    return rawStatuses.length
      ? `${alias}.status IN (${sqlStringList(rawStatuses)})`
      : undefined;
  }

  const excludedRawStatuses = [
    ...new Set(
      INVOCATION_STATUSES.map(
        (status) => INVOCATION_STATUS_DEFINITIONS[status].sysInvocationStatus,
      ).filter((status): status is string => Boolean(status)),
    ),
  ].filter((rawStatus) =>
    INVOCATION_STATUSES.filter(
      (status) =>
        INVOCATION_STATUS_DEFINITIONS[status].sysInvocationStatus === rawStatus,
    ).every((status) => selected.has(status)),
  );
  if (excludedRawStatuses.length === 1) {
    return `${alias}.status != '${excludedRawStatuses[0]}'`;
  }
  return excludedRawStatuses.length
    ? `${alias}.status NOT IN (${sqlStringList(excludedRawStatuses)})`
    : undefined;
}

export function fieldFilterClause(
  filter: FilterItem,
  source: InvocationColumnSource,
  features: ReadonlySet<string> = new Set(),
): string | undefined {
  const table =
    source.type === 'invocation' ? 'sys_invocation' : 'sys_invocation_status';
  const tableField = getInvocationListFieldOnTable(
    filter.field,
    table,
    features,
  );
  if (!tableField) return undefined;
  const column = `${source.alias}.${tableField.column}`;
  const clause = filterToSql(filter, column);
  if (
    (filter.field === 'deployment' || filter.field === 'deployment_tag') &&
    clause &&
    (filter.operation === 'NOT_EQUALS' || filter.operation === 'NOT_IN')
  ) {
    // SQL excludes NULL from negative comparisons. A NULL deployment means
    // "not pinned" and a NULL deployment tag means "untagged", so both should
    // match NOT_EQUALS and NOT_IN filters.
    return `(${clause} OR ${column} IS NULL)`;
  }
  return clause;
}

export function invocationStatusColumnName(field: InvocationListField) {
  return (
    getInvocationListFieldOnTable(field, 'sys_invocation_status')?.column ??
    field
  );
}

export function invocationStatusColumnForField(
  field: InvocationListField,
  alias: string,
) {
  return `${alias}.${invocationStatusColumnName(field)}`;
}

/** Returns non-status predicates evaluated by `sys_invocation_status`. */
export function invocationStatusFilterClauses(
  filters: InvocationFilterV2[],
  alias: string,
  features: ReadonlySet<string> = new Set(),
) {
  const source = { type: 'invocation-status', alias } as const;
  return (filters as FilterItem[])
    .filter((filter) => filter.field !== 'status')
    .map((filter) => fieldFilterClause(filter, source, features))
    .filter((clause): clause is string => Boolean(clause));
}

export function invocationStatusClauses(
  filters: InvocationFilterV2[],
  invocationStatusAlias: string,
  invocationStateAlias: string,
  features: ReadonlySet<string> = new Set(),
): string[] {
  const source: InvocationFilterSource = {
    type: 'invocation-status',
    alias: invocationStatusAlias,
    stateAlias: invocationStateAlias,
  };
  const clauses = filters.flatMap((filter) => {
    if (filter.field !== 'status') {
      const clause = fieldFilterClause(filter as FilterItem, source, features);
      return clause ? [clause] : [];
    }
    const raw = rawStatusPrefilter(filter as FilterItem, invocationStatusAlias);
    const values = new Set(statusValues(filter as FilterItem));
    if (
      raw &&
      values.size === TERMINAL_INVOCATION_STATUSES.length &&
      TERMINAL_INVOCATION_STATUSES.every((status) => values.has(status))
    ) {
      return [raw];
    }
    return [raw, statusFilterClause(filter as FilterItem, source)].filter(
      (clause): clause is string => Boolean(clause),
    );
  });
  return clauses;
}
