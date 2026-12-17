import type { FilterItem } from '@restate/data-access-admin-api-spec';
import { quoteSqlString } from './shared.js';
import { containsCondition } from './structuredStringFilters.js';

function valueCondition(filter: FilterItem) {
  const text = String(('value' in filter && filter.value) || '');
  const exact = [text, JSON.stringify(text)].map(quoteSqlString).join(', ');
  switch (filter.operation) {
    case 'EQUALS':
      return `value_utf8 IN (${exact})`;
    case 'NOT_EQUALS':
      return `(value_utf8 NOT IN (${exact}) OR value_utf8 IS NULL)`;
    case 'CONTAINS':
      return containsCondition('value_utf8', text);
    case 'NOT_CONTAINS':
      return `(${containsCondition('value_utf8', text, 'NOT LIKE')} OR value_utf8 IS NULL)`;
    default:
      return undefined;
  }
}

export function parseStateFilters(filters: FilterItem[] = []): {
  stateConditions: string[];
  error?: string;
} {
  const stateConditions: string[] = [];
  for (const filter of filters) {
    const condition = valueCondition(filter);
    if (!condition) {
      return {
        stateConditions: [],
        error: `Unsupported state filter operation for ${filter.field}: ${filter.operation}`,
      };
    }
    stateConditions.push(
      `key = ${quoteSqlString(filter.field)} AND ${condition}`,
    );
  }
  return { stateConditions };
}

export const LISTED_ROW = 1;

export function stateFilterBit(index: number) {
  return 2 ** (index + 1);
}

export function hasRowsFrom(sources: number[]) {
  return `BIT_OR(source) = ${sources.reduce((sum, source) => sum + source, 0)}`;
}
