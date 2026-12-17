import {
  parseStructuredStringFilters,
  structuredStringFilterClause,
} from './structuredStringFilters.js';

const clauseOf = (filters: unknown[]) => {
  const parsed = parseStructuredStringFilters(filters, ['key', 'scope']);
  expect(parsed.error).toBeUndefined();
  return structuredStringFilterClause(parsed.filters, {
    key: 'service_key',
    scope: 'scope',
  });
};

describe('structuredStringFilters', () => {
  it('keeps rows without a scope when a filter excludes one', () => {
    expect(
      clauseOf([
        {
          field: 'key',
          type: 'STRING',
          operation: 'NOT_CONTAINS',
          value: '50%',
        },
        {
          field: 'scope',
          type: 'STRING',
          operation: 'NOT_EQUALS',
          value: "bob's",
        },
      ]),
    ).toBe(`
      AND (LOWER(service_key) NOT LIKE '%50\\%%' OR service_key IS NULL)
      AND (scope != 'bob''s' OR scope IS NULL)`);
  });

  it('needs no value to look for a missing scope', () => {
    expect(
      clauseOf([
        { field: 'scope', type: 'STRING', operation: 'IS NULL' },
        { field: 'scope', type: 'STRING', operation: 'IS NOT NULL' },
      ]),
    ).toBe(`
      AND scope IS NULL
      AND scope IS NOT NULL`);
  });

  it('rejects an unknown operation and a missing value', () => {
    const parse = (filter: Record<string, unknown>) =>
      parseStructuredStringFilters(
        [{ field: 'key', type: 'STRING', ...filter }],
        ['key'],
      ).error;

    expect(parse({ operation: 'IN', value: 'a' })).toBe(
      'Unsupported filter operation for key: IN',
    );
    expect(parse({ operation: 'NOT_EQUALS' })).toBe(
      'Invalid filter value for key',
    );
  });
});
