import { describe, expect, it } from 'vitest';
import { SORT_NONE } from '@restate/features-invocations-route';
import {
  getInvocationsPageParams,
  getInvocationsTabScan,
  getInvocationsTabSort,
  writeInvocationsTabSort,
} from './useInvocationsTab';

const created = { field: 'created_at', order: 'DESC' } as const;

describe('invocations tab sort', () => {
  it('starts newest first even on servers that support transition sorting', () => {
    for (const canSort of [true, false]) {
      for (const search of [
        '',
        'sort_field=none',
        'sort_field=created_at&sort_order=invalid',
      ]) {
        expect(
          getInvocationsTabSort(new URLSearchParams(search), canSort),
        ).toEqual(created);
      }
    }
  });

  it('restores a supported transition sort and falls back when filters invalidate it', () => {
    const params = new URLSearchParams(
      'sort_field=transitioned_at&sort_order=ASC',
    );
    expect(getInvocationsTabSort(params, true)).toEqual({
      field: 'transitioned_at',
      order: 'ASC',
    });
    expect(getInvocationsTabSort(params, false)).toEqual(created);
  });

  it('preserves the tab, handler and filters when switching direction and resetting the header', () => {
    const params = new URLSearchParams(
      'tab=invocations&handler=run&filter_status=running',
    );
    const asc = writeInvocationsTabSort(params, {
      field: 'created_at',
      order: 'ASC',
    });
    expect(getInvocationsTabSort(asc, false)).toEqual({
      ...created,
      order: 'ASC',
    });
    const reset = writeInvocationsTabSort(asc, {
      field: SORT_NONE,
      order: 'DESC',
    });
    expect(getInvocationsTabSort(reset, false)).toEqual(created);
    expect(reset.get('sort_field')).toBe('created_at');
    for (const [key, value] of params) expect(reset.get(key)).toBe(value);
    expect(params.has('sort_field')).toBe(false);
  });
});

describe('invocations tab scan', () => {
  it('starts with a partial scan only on servers without entry indexes', () => {
    const none = new URLSearchParams();
    const complete = new URLSearchParams('scan=complete');
    expect(getInvocationsTabScan(none, false)).toBe('partial');
    expect(getInvocationsTabScan(complete, false)).toBe('complete');
    expect(getInvocationsTabScan(none, true)).toBeUndefined();
    expect(getInvocationsTabScan(complete, true)).toBeUndefined();
    expect(getInvocationsPageParams([], created, 'partial').get('scan')).toBe(
      'partial',
    );
    expect(getInvocationsPageParams([], created).has('scan')).toBe(false);
  });
});

describe('invocations page link', () => {
  it.each([
    'deployment',
    'target_service_name',
    'target_handler_name',
  ] as const)('carries the %s, status and order', (field) => {
    const params = getInvocationsPageParams(
      [
        { field, type: 'STRING_LIST', operation: 'IN', value: ['value/a'] },
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'NOT_IN',
          value: ['running'],
        },
      ],
      { ...created, order: 'ASC' },
    );
    expect(params.get('filter_' + field)).toBe(
      JSON.stringify({ operation: 'IN', value: ['value/a'] }),
    );
    expect(params.get('filter_status')).toBe(
      JSON.stringify({ operation: 'NOT_IN', value: ['running'] }),
    );
    expect([params.get('sort_field'), params.get('sort_order')]).toEqual([
      'created_at',
      'ASC',
    ]);
  });
});
