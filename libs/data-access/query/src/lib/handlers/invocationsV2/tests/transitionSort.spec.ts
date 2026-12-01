import { describe, expect, it } from 'vitest';
import { INVOCATION_STAGE_COLUMNS_FEATURE } from '../../../uiFeatures.js';
import {
  entryTablesSupportFilters,
  getInvocationTransitionSort,
  isTransitionSortDefault,
  transitionSortSupportsFilters,
} from '../list/transitionSort.js';

describe('entryTablesSupportFilters', () => {
  it('accepts filters available on VQueue tables or the entry indexes', () => {
    expect(
      entryTablesSupportFilters([
        'status',
        'stage',
        'target_service_name',
        'target_service_key',
        'scope',
        'deployment',
        'created_at',
      ]),
    ).toBe(true);
    expect(entryTablesSupportFilters([])).toBe(true);
  });

  it('rejects filters only available on invocation tables', () => {
    expect(entryTablesSupportFilters(['target_handler_name'])).toBe(false);
    expect(entryTablesSupportFilters(['status', 'idempotency_key'])).toBe(
      false,
    );
    expect(entryTablesSupportFilters(['invoked_by'])).toBe(false);
  });
});

describe('getInvocationTransitionSort', () => {
  it('reads the transition sort mode from the features', () => {
    expect(
      getInvocationTransitionSort({
        features: new Set([INVOCATION_STAGE_COLUMNS_FEATURE]),
      }),
    ).toBe('stage-columns');
    expect(
      getInvocationTransitionSort({
        features: new Set(['indexes_v1', 'ui:indexes_v1']),
      }),
    ).toBe('entry-tables');
    expect(
      getInvocationTransitionSort({
        features: new Set([
          INVOCATION_STAGE_COLUMNS_FEATURE,
          'indexes_v1',
          'ui:indexes_v1',
        ]),
      }),
    ).toBe('stage-columns');
    expect(
      getInvocationTransitionSort({ features: new Set(['indexes_v1']) }),
    ).toBeUndefined();
  });
});

describe('transitionSortSupportsFilters', () => {
  it('needs a status filter with stage columns, alongside any other filter', () => {
    expect(
      transitionSortSupportsFilters('stage-columns', [
        'target_handler_name',
        'invoked_by',
        'status',
      ]),
    ).toBe(true);
    expect(
      transitionSortSupportsFilters('stage-columns', ['target_handler_name']),
    ).toBe(false);
    expect(transitionSortSupportsFilters('stage-columns', [])).toBe(false);
  });

  it('accepts only entry-table filters with the legacy indexes', () => {
    expect(transitionSortSupportsFilters('entry-tables', ['status'])).toBe(
      true,
    );
    expect(
      transitionSortSupportsFilters('entry-tables', ['target_handler_name']),
    ).toBe(false);
  });

  it('rejects every filter without a transition sort', () => {
    expect(transitionSortSupportsFilters(undefined, [])).toBe(false);
  });
});

describe('isTransitionSortDefault', () => {
  it('needs a status filter with stage columns', () => {
    expect(isTransitionSortDefault('stage-columns', ['status'])).toBe(true);
    expect(
      isTransitionSortDefault('stage-columns', [
        'target_handler_name',
        'status',
      ]),
    ).toBe(true);
    expect(isTransitionSortDefault('stage-columns', [])).toBe(false);
    expect(
      isTransitionSortDefault('stage-columns', ['target_service_name']),
    ).toBe(false);
  });

  it('keeps the legacy index default for every filter', () => {
    expect(isTransitionSortDefault('entry-tables', [])).toBe(true);
  });

  it('is never the default without a transition sort', () => {
    expect(isTransitionSortDefault(undefined, ['status'])).toBe(false);
  });
});
