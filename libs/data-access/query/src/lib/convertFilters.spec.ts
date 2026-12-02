import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  convertFilters,
  resolveRelativeDateFilters,
} from './convertFilters.js';
import { filterToSql } from './handlers/invocationsV2/shared.js';

describe('convertFilters', () => {
  it('escapes quotes in string, list and pattern values', () => {
    expect(
      convertFilters([
        {
          field: 'service_key',
          type: 'STRING',
          operation: 'EQUALS',
          value: "qa'key%_1013",
        },
        {
          field: 'scope',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ["a'b", 'c'],
        },
        {
          field: 'key',
          type: 'STRING',
          operation: 'CONTAINS',
          value: "it's",
        },
      ]),
    ).toBe(
      `WHERE "service_key" = 'qa''key%_1013' AND scope IN ('a''b', 'c') AND "key" LIKE '%it''s%'`,
    );
  });

  it('turns empty lists into constant predicates', () => {
    expect(
      convertFilters([
        { field: 'scope', type: 'STRING_LIST', operation: 'IN', value: [] },
        { field: 'key', type: 'STRING_LIST', operation: 'NOT_IN', value: [] },
      ]),
    ).toBe('WHERE FALSE AND TRUE');
  });

  describe('relative dates', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('resolves them when the SQL is built', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
      expect(
        convertFilters([
          {
            field: 'created_at',
            type: 'DATE',
            operation: 'AFTER',
            value: 'now-1h',
          },
          {
            field: 'modified_at',
            type: 'DATE',
            operation: 'BEFORE',
            value: '2026-12-01T10:00:00.000Z',
          },
        ]),
      ).toBe(
        `WHERE created_at > '2026-12-02T11:00:00.000Z' AND modified_at < '2026-12-01T10:00:00.000Z'`,
      );
      expect(
        filterToSql(
          {
            field: 'completed_at',
            type: 'DATE',
            operation: 'BEFORE',
            value: 'now-1d',
          },
          'completed_at',
        ),
      ).toBe(`completed_at < '2026-12-01T12:00:00.000Z'`);

      vi.setSystemTime(new Date('2026-12-02T13:00:00.000Z'));
      expect(
        filterToSql(
          {
            field: 'completed_at',
            type: 'DATE',
            operation: 'AFTER',
            value: 'now-15m',
          },
          'completed_at',
        ),
      ).toBe(`completed_at > '2026-12-02T12:45:00.000Z'`);
    });

    it('freezes them once for a batch', () => {
      const now = new Date('2026-12-02T12:00:00.000Z').getTime();
      const createdAt = new Date('2026-11-01T00:00:00.000Z');
      expect(
        resolveRelativeDateFilters(
          [
            {
              field: 'created_at',
              type: 'DATE',
              operation: 'BETWEEN',
              value: { start: 'now-2d', end: '2026-12-01T10:00:00.000Z' },
              isActionImplicitFilter: false,
            },
            {
              field: 'modified_at',
              type: 'DATE',
              operation: 'BEFORE',
              value: 'now-1h',
            },
            {
              field: 'completed_at',
              type: 'DATE',
              operation: 'AFTER',
              value: createdAt as unknown as string,
            },
            {
              field: 'status',
              type: 'STRING',
              operation: 'EQUALS',
              value: 'running',
            },
          ],
          now,
        ),
      ).toEqual([
        {
          field: 'created_at',
          type: 'DATE',
          operation: 'BETWEEN',
          value: {
            start: '2026-11-30T12:00:00.000Z',
            end: '2026-12-01T10:00:00.000Z',
          },
          isActionImplicitFilter: false,
        },
        {
          field: 'modified_at',
          type: 'DATE',
          operation: 'BEFORE',
          value: '2026-12-02T11:00:00.000Z',
        },
        {
          field: 'completed_at',
          type: 'DATE',
          operation: 'AFTER',
          value: createdAt,
        },
        {
          field: 'status',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'running',
        },
      ]);
    });
  });
});
