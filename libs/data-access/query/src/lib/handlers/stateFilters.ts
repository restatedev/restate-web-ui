import type { FilterItem } from '@restate/data-access-admin-api-spec';
import { quoteSqlString } from './shared.js';
import { quoteSqlContainsPattern } from './structuredStringFilters.js';

const MATCHING_STATE = 'matching_state';

function valueCondition(filter: FilterItem) {
  const text = String(('value' in filter && filter.value) || '');
  const exact = [text, JSON.stringify(text)].map(quoteSqlString).join(', ');
  switch (filter.operation) {
    case 'EQUALS':
      return `IN (${exact})`;
    case 'NOT_EQUALS':
      return `NOT IN (${exact})`;
    case 'CONTAINS':
      return `ILIKE ${quoteSqlContainsPattern(text)}`;
    case 'NOT_CONTAINS':
      return `NOT ILIKE ${quoteSqlContainsPattern(text)}`;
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
      `${MATCHING_STATE}.key = ${quoteSqlString(filter.field)}
          AND ${MATCHING_STATE}.value_utf8 ${condition}`,
    );
  }
  return { stateConditions };
}

export function stateFilterClause(
  stateConditions: string[],
  {
    services,
    object,
    scope,
  }: {
    services: string[];
    object: { lockName: string } | { service: string; key: string };
    scope: string;
  },
) {
  const isSameObject =
    'lockName' in object
      ? `concat(${MATCHING_STATE}.service_name, '/', ${MATCHING_STATE}.service_key) = ${object.lockName}`
      : `${MATCHING_STATE}.service_name = ${object.service}
          AND ${MATCHING_STATE}.service_key = ${object.key}`;
  return stateConditions
    .map(
      (condition) => `
      AND EXISTS (
        SELECT 1
        FROM state AS ${MATCHING_STATE}
        WHERE ${MATCHING_STATE}.service_name IN (${Array.from(new Set(services), quoteSqlString).join(', ')})
          AND ${isSameObject}
          AND (${MATCHING_STATE}.scope IS NOT DISTINCT FROM ${scope})
          AND ${condition}
      )`,
    )
    .join('');
}
