import type { FilterItem } from '@restate/data-access-admin-api-spec';
import { invocationCountMode } from './invocationCountMode';

const is = (field: string, ...value: string[]): FilterItem => ({
  field,
  type: 'STRING_LIST',
  operation: 'IN',
  value,
});
const equals = (field: string, value: string): FilterItem => ({
  field,
  type: 'STRING',
  operation: 'EQUALS',
  value,
});

describe('invocationCountMode', () => {
  it.each([
    ['invocation IDs', [is('id', 'inv_1', 'inv_2')]],
    ['one VQueue', [equals('vqueue_id', 'vq_1'), is('status', 'succeeded')]],
    [
      'one Virtual Object key',
      [is('target_service_name', 'Cart'), equals('target_service_key', 'a')],
    ],
  ])('counts %s exactly', (_, filters) => {
    expect(invocationCountMode(filters)).toEqual({ type: 'exact' });
  });

  it.each([
    ['a status', [is('status', 'ready')]],
    ['a service', [is('target_service_name', 'Cart')]],
    ['a key in every service', [equals('target_service_key', 'a')]],
    [
      'several keys',
      [is('target_service_name', 'Cart'), is('target_service_key', 'a', 'b')],
    ],
    [
      'every other VQueue',
      [
        {
          field: 'vqueue_id',
          type: 'STRING',
          operation: 'NOT_EQUALS',
          value: 'vq_1',
        } satisfies FilterItem,
      ],
    ],
  ])('samples the count for %s', (_, filters) => {
    expect(invocationCountMode(filters)).toEqual({
      type: 'sampled',
      sampleSize: 1_000_000,
    });
  });
});
