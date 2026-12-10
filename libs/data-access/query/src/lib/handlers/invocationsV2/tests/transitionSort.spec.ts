import { describe, expect, it } from 'vitest';
import { INVOCATION_STAGE_COLUMNS_FEATURE } from '../../../uiFeatures.js';
import {
  entryTablesSupportFilters,
  getInvocationTransitionSort,
  isTransitionSortDefault,
  isTransitionSortIndexed,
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
  const INDEXED = [
    INVOCATION_STAGE_COLUMNS_FEATURE,
    'indexes',
    'query_engine_v2_default',
    'query_engine.stats_tables',
  ];

  it('reads the stage columns from the entry index only with V2 by default and complete indexes', () => {
    expect(getInvocationTransitionSort({ features: new Set(INDEXED) })).toBe(
      'stage-index',
    );
    for (const missing of INDEXED.slice(1)) {
      expect(
        getInvocationTransitionSort({
          features: new Set(INDEXED.filter((feature) => feature !== missing)),
        }),
      ).toBe('stage-columns');
    }
  });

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
    for (const transitionSort of ['stage-index', 'stage-columns'] as const) {
      expect(
        transitionSortSupportsFilters(transitionSort, [
          'target_handler_name',
          'invoked_by',
          'status',
        ]),
      ).toBe(true);
      expect(
        transitionSortSupportsFilters(transitionSort, ['target_handler_name']),
      ).toBe(false);
      expect(transitionSortSupportsFilters(transitionSort, [])).toBe(false);
    }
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

describe('isTransitionSortIndexed', () => {
  it('needs a status filter on the V2 entry indexes', () => {
    expect(isTransitionSortIndexed('stage-index', ['status'])).toBe(true);
    expect(
      isTransitionSortIndexed('stage-index', ['target_service_name']),
    ).toBe(false);
  });

  it('is a full scan with the stage columns alone', () => {
    expect(isTransitionSortIndexed('stage-columns', ['status'])).toBe(false);
  });

  it('accepts only entry-table filters with the legacy indexes', () => {
    expect(isTransitionSortIndexed('entry-tables', ['status'])).toBe(true);
    expect(
      isTransitionSortIndexed('entry-tables', ['target_handler_name']),
    ).toBe(false);
  });

  it('is never indexed without a transition sort', () => {
    expect(isTransitionSortIndexed(undefined, ['status'])).toBe(false);
  });
});

describe('isTransitionSortDefault', () => {
  it('is never the default with the stage columns, whatever the filters', () => {
    for (const transitionSort of ['stage-index', 'stage-columns'] as const) {
      expect(isTransitionSortDefault(transitionSort)).toBe(false);
    }
  });

  it('keeps the legacy index default', () => {
    expect(isTransitionSortDefault('entry-tables')).toBe(true);
  });

  it('is never the default without a transition sort', () => {
    expect(isTransitionSortDefault(undefined)).toBe(false);
  });
});
