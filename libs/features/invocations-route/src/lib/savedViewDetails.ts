import {
  QueryClause,
  type QueryClauseSchema,
  type QueryClauseType,
} from '@restate/ui-query-builder';
import type {
  SavedViewDetail,
  SavedViewFilterDetail,
} from '@restate/ui-saved-views';
import { COLUMN_NAMES, COLUMN_QUERY_PREFIX, type ColumnKey } from './columns';

const FILTER_PREFIX = 'filter_';
const SCAN_LABELS: Record<string, string> = {
  partial: 'Partial',
  complete: 'Complete',
};

function columnName(key: string) {
  return COLUMN_NAMES[key as ColumnKey] ?? key;
}

function describeFilter(
  field: string,
  raw: string,
  schema: QueryClauseSchema<QueryClauseType>[],
): SavedViewFilterDetail {
  const fieldSchema = schema.find(({ id }) => id === field);
  if (!fieldSchema) return { label: columnName(field) };
  const clause = QueryClause.fromJSON(fieldSchema, raw);
  return {
    label: clause.label,
    operation: clause.operationLabel,
    value: clause.valueLabel || undefined,
  };
}

function describeSort(params: URLSearchParams) {
  const field = params.get('sort_field');
  if (!field || field === 'none') return [];
  const order = params.get('sort_order') === 'ASC' ? 'ascending' : 'descending';
  return [`${columnName(field)}, ${order}`];
}

export function describeSavedViewValue(
  value: string,
  schema: QueryClauseSchema<QueryClauseType>[],
): SavedViewDetail[] {
  const params = new URLSearchParams(value);
  const filters = Array.from(params.entries())
    .filter(([key]) => key.startsWith(FILTER_PREFIX))
    .map(([key, raw]) =>
      describeFilter(key.slice(FILTER_PREFIX.length), raw, schema),
    );
  const columns = params.getAll(COLUMN_QUERY_PREFIX).map(columnName);
  const scan = params.get('scan');
  return [
    { label: 'Filters', values: filters, emptyText: 'All invocations' },
    { label: 'Sort', values: describeSort(params), emptyText: 'Default' },
    {
      label: 'Columns',
      values: columns.length > 0 ? [columns.join(', ')] : [],
      emptyText: 'Default',
    },
    {
      label: 'Scan',
      values: scan ? [SCAN_LABELS[scan] ?? scan] : [],
      emptyText: 'Default',
    },
  ];
}
