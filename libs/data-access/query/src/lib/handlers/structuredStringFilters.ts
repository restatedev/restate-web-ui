import { quoteSqlString } from './shared.js';

const VALUE_OPERATIONS = [
  'EQUALS',
  'NOT_EQUALS',
  'CONTAINS',
  'NOT_CONTAINS',
] as const;
const NULL_OPERATIONS = ['IS NULL', 'IS NOT NULL'] as const;
const MAX_VALUE_LENGTH = 1024;

export type StructuredStringFilter<Field extends string> = { field: Field } & (
  | { operation: (typeof VALUE_OPERATIONS)[number]; value: string }
  | { operation: (typeof NULL_OPERATIONS)[number] }
);

interface StructuredStringFilterExpression {
  expression: string;
  equalsExpression?: string;
  equalsValue?: (value: string) => string;
}

export function quoteSqlContainsPattern(value: string) {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
  return quoteSqlString(`%${escaped}%`);
}

export function containsCondition(
  expression: string,
  value: string,
  operator: 'LIKE' | 'NOT LIKE' = 'LIKE',
) {
  return `LOWER(${expression}) ${operator} ${quoteSqlContainsPattern(value.toLowerCase())}`;
}

export function parseStructuredStringFilters<Field extends string>(
  filters: unknown,
  allowedFields: readonly Field[],
): { filters: StructuredStringFilter<Field>[]; error?: string } {
  if (filters === undefined) return { filters: [] };
  if (!Array.isArray(filters)) {
    return { filters: [], error: 'Filters must be an array' };
  }

  const allowed = new Set<string>(allowedFields);
  const parsed: StructuredStringFilter<Field>[] = [];
  for (const candidate of filters) {
    if (!candidate || typeof candidate !== 'object') {
      return { filters: [], error: 'Filter must be an object' };
    }
    const filter = candidate as Record<string, unknown>;
    const field = String(filter['field'] ?? 'unknown');
    if (!allowed.has(field)) {
      return { filters: [], error: `Unsupported filter field: ${field}` };
    }
    if (filter['type'] !== 'STRING') {
      return {
        filters: [],
        error: `Unsupported filter type for ${field}: ${String(filter['type'])}`,
      };
    }
    const nullOperation = NULL_OPERATIONS.find(
      (candidate) => candidate === filter['operation'],
    );
    if (nullOperation) {
      parsed.push({ field: field as Field, operation: nullOperation });
      continue;
    }
    const operation = VALUE_OPERATIONS.find(
      (candidate) => candidate === filter['operation'],
    );
    if (!operation) {
      return {
        filters: [],
        error: `Unsupported filter operation for ${field}: ${String(filter['operation'])}`,
      };
    }
    const value = filter['value'];
    if (
      typeof value !== 'string' ||
      value.length === 0 ||
      value.length > MAX_VALUE_LENGTH
    ) {
      return {
        filters: [],
        error: `Invalid filter value for ${field}`,
      };
    }
    parsed.push({ field: field as Field, operation, value });
  }
  return { filters: parsed };
}

export function structuredStringFilterConditions<Field extends string>(
  filters: StructuredStringFilter<Field>[],
  expressions: Record<Field, string | StructuredStringFilterExpression>,
) {
  return filters.map((filter) => {
    const configuration = expressions[filter.field];
    const expression =
      typeof configuration === 'string'
        ? configuration
        : configuration.expression;
    const equalsExpression =
      typeof configuration === 'string'
        ? configuration
        : (configuration.equalsExpression ?? configuration.expression);
    const exactValue = (value: string) =>
      quoteSqlString(
        typeof configuration === 'string'
          ? value
          : (configuration.equalsValue?.(value) ?? value),
      );
    switch (filter.operation) {
      case 'EQUALS':
        return `${equalsExpression} = ${exactValue(filter.value)}`;
      case 'NOT_EQUALS':
        return `(${equalsExpression} != ${exactValue(filter.value)} OR ${equalsExpression} IS NULL)`;
      case 'CONTAINS':
        return containsCondition(expression, filter.value);
      case 'NOT_CONTAINS':
        return `(${containsCondition(expression, filter.value, 'NOT LIKE')} OR ${expression} IS NULL)`;
      case 'IS NULL':
      case 'IS NOT NULL':
        return `${expression} ${filter.operation}`;
    }
  });
}

export function structuredStringFilterClause<Field extends string>(
  ...args: Parameters<typeof structuredStringFilterConditions<Field>>
) {
  return structuredStringFilterConditions(...args)
    .map((condition) => `\n      AND ${condition}`)
    .join('');
}
