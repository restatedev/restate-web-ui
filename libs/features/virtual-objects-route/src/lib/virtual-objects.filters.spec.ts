import { createStateFilter } from '@restate/features-state-object-route';
import { QueryClause } from '@restate/ui-filter-builder';
import {
  createVirtualObjectKeyFilter,
  fromStateSectionSearch,
  getFilteredObject,
  preferFilteredScope,
  readVirtualObjectFilters,
  toVirtualObjectFilters,
  VIRTUAL_OBJECT_FILTER_SCHEMA,
  writeVirtualObjectFilters,
} from './virtual-objects.filters';
import { STATUS_QUERY_PARAM } from './virtual-objects.search';

function scopeFilter(value: string) {
  const schema = VIRTUAL_OBJECT_FILTER_SCHEMA.find(({ id }) => id === 'scope');
  if (!schema) throw new Error('Missing scope filter schema');
  return new QueryClause(schema, { operation: 'EQUALS', value });
}

describe('Virtual Object filters', () => {
  it('creates a contains filter from direct key input', () => {
    const clause = createVirtualObjectKeyFilter('  customer-1  ');

    expect(clause && toVirtualObjectFilters([clause])).toEqual({
      filters: [
        {
          field: 'key',
          type: 'STRING',
          operation: 'CONTAINS',
          value: 'customer-1',
        },
      ],
      stateFilters: [],
    });
  });

  it('names the object to open when a service has no match for the key', () => {
    const key = createVirtualObjectKeyFilter('cart.1');
    const clauses = key ? [key] : [];
    const { filters } = toVirtualObjectFilters(clauses);
    const scoped = toVirtualObjectFilters([...clauses, scopeFilter('eu')]);

    expect(getFilteredObject(['acme.Cart'], filters)).toEqual({
      service: 'acme.Cart',
      key: 'cart.1',
    });
    expect(getFilteredObject(['acme.Cart'], scoped.filters)).toEqual({
      service: 'acme.Cart',
      key: 'cart.1',
      scope: 'eu',
    });
    expect(
      getFilteredObject(['acme.Cart', 'acme.Chat'], filters),
    ).toBeUndefined();
    expect(getFilteredObject(['acme.Cart'], [])).toBeUndefined();
  });

  it('prefers the filtered scope when a key exists in several', () => {
    const unscoped = { service: 'acme.Cart', key: 'sam' };
    const eu = { ...unscoped, scope: 'eu' };
    const us = { ...unscoped, scope: 'us' };
    const { filters } = toVirtualObjectFilters([scopeFilter('eu')]);

    expect(preferFilteredScope([unscoped, eu, us], filters)).toEqual([eu]);
    expect(preferFilteredScope([unscoped, us], filters)).toEqual([
      unscoped,
      us,
    ]);
    expect(preferFilteredScope([unscoped, eu], [])).toEqual([unscoped, eu]);
  });

  it('maps a scope equality clause', () => {
    expect(toVirtualObjectFilters([scopeFilter('tenant-a')]).filters).toEqual([
      {
        field: 'scope',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'tenant-a',
      },
    ]);
  });

  it('surfaces and migrates a legacy search parameter', () => {
    const searchParams = new URLSearchParams({
      service: 'acme.Cart',
      q: 'customer',
    });
    const clauses = readVirtualObjectFilters(searchParams);

    expect(toVirtualObjectFilters(clauses).filters).toEqual([
      {
        field: 'key',
        type: 'STRING',
        operation: 'CONTAINS',
        value: 'customer',
      },
    ]);

    const migrated = writeVirtualObjectFilters(searchParams, clauses);
    expect(migrated.get('service')).toBe('acme.Cart');
    expect(migrated.has('q')).toBe(false);
    expect(migrated.has('filter_key')).toBe(true);
  });

  it('keeps several state filters apart, whatever their state keys are called', () => {
    const clauses = [
      createStateFilter('status', { operation: 'EQUALS', value: 'abandoned' }),
      createStateFilter('cart.total', { operation: 'CONTAINS', value: '9' }),
      createStateFilter('key', { operation: 'NOT_EQUALS', value: 'a' }),
      scopeFilter('tenant-a'),
    ];
    const written = writeVirtualObjectFilters(new URLSearchParams(), clauses);
    const read = readVirtualObjectFilters(written);

    expect(new Set(read.map(({ id }) => id)).size).toBe(4);
    expect(toVirtualObjectFilters(read)).toEqual({
      filters: [
        {
          field: 'scope',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'tenant-a',
        },
      ],
      stateFilters: [
        {
          field: 'status',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'abandoned',
        },
        {
          field: 'cart.total',
          type: 'STRING',
          operation: 'CONTAINS',
          value: '9',
        },
        {
          field: 'key',
          type: 'STRING',
          operation: 'NOT_EQUALS',
          value: 'a',
        },
      ],
    });
  });

  it('keeps the status, the service and the sort when filters change', () => {
    const searchParams = new URLSearchParams({
      service: 'acme.Cart',
      [STATUS_QUERY_PARAM]: 'paused',
      sort_field: 'inbox',
      'filter_state.status': '{"operation":"EQUALS","value":"open"}',
    });

    expect(
      Object.fromEntries(writeVirtualObjectFilters(searchParams, [])),
    ).toEqual({
      service: 'acme.Cart',
      [STATUS_QUERY_PARAM]: 'paused',
      sort_field: 'inbox',
    });
  });

  it('ignores a state filter with an unknown operation', () => {
    const searchParams = new URLSearchParams({
      'filter_state.status': '{"operation":"IN","value":["a"]}',
      'filter_state.total': 'not json',
    });

    expect(
      toVirtualObjectFilters(readVirtualObjectFilters(searchParams)),
    ).toEqual({ filters: [], stateFilters: [] });
  });

  it('translates the filters of a State page link', () => {
    const search = fromStateSectionSearch(
      new URLSearchParams({
        sysFilter_service_key: '{"operation":"EQUALS","value":"cart-1"}',
        sysFilter_scope: '{"operation":"EQUALS","value":"tenant-a"}',
        filter_status:
          '{"operation":"EQUALS","value":"abandoned","fieldValue":"status"}',
        column: 'status',
      }),
    );

    expect(toVirtualObjectFilters(readVirtualObjectFilters(search))).toEqual({
      filters: [
        { field: 'key', type: 'STRING', operation: 'EQUALS', value: 'cart-1' },
        {
          field: 'scope',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'tenant-a',
        },
      ],
      stateFilters: [
        {
          field: 'status',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'abandoned',
        },
      ],
    });
    expect(search.has(STATUS_QUERY_PARAM)).toBe(false);
    expect(search.has('column')).toBe(false);
  });

  it('keeps the filters of a State page link that exclude a key or look for a missing scope', () => {
    const search = fromStateSectionSearch(
      new URLSearchParams({
        sysFilter_service_key: '{"operation":"NOT_CONTAINS","value":"test"}',
        sysFilter_scope: '{"operation":"IS NULL"}',
      }),
    );

    expect(
      toVirtualObjectFilters(readVirtualObjectFilters(search)).filters,
    ).toEqual([
      {
        field: 'key',
        type: 'STRING',
        operation: 'NOT_CONTAINS',
        value: 'test',
      },
      { field: 'scope', type: 'STRING', operation: 'IS NULL' },
    ]);
  });

  it('tells a state key apart from the status of the object', () => {
    expect(
      createStateFilter('status', { operation: 'EQUALS', value: 'open' }).label,
    ).toBe('state.status');
  });

  it('moves the key filter of a State page link to the Workflow ID', () => {
    const filter = '{"operation":"EQUALS","value":"order-1"}';

    expect(
      Object.fromEntries(
        fromStateSectionSearch(
          new URLSearchParams({ sysFilter_service_key: filter }),
          'filter_id',
        ),
      ),
    ).toEqual({ filter_id: filter });
  });
});
