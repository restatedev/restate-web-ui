import { afterEach, describe, expect, it } from 'vitest';
import {
  deriveSortFromUrl,
  getDefaultSort,
  isSortValid,
  setDefaultSort,
  supportsTransitionSort,
} from './useInvocationsQueryFilters';
import { getUserLastSort, setUserLastSort } from './userPreferences';

const STATUS_FILTER = `filter_status=${encodeURIComponent(
  JSON.stringify({ operation: 'IN', value: ['running'] }),
)}`;
const HANDLER_FILTER = `filter_target_handler_name=${encodeURIComponent(
  JSON.stringify({ operation: 'EQUALS', value: 'run' }),
)}`;

describe('invocation sort defaults', () => {
  afterEach(() => localStorage.clear());

  it('defaults to created_at when the transition sort is unavailable', () => {
    const params = setDefaultSort(
      new URLSearchParams(STATUS_FILTER),
      undefined,
    );
    expect(params.get('sort_field')).toBe('created_at');
    expect(params.get('sort_order')).toBe('DESC');
  });

  it('defaults to transitioned_at with a status filter when the server reads it from the entry index', () => {
    const params = setDefaultSort(
      new URLSearchParams(`${STATUS_FILTER}&${HANDLER_FILTER}`),
      'stage-index',
    );
    expect(params.get('sort_field')).toBe('transitioned_at');
    expect(params.get('sort_order')).toBe('DESC');
  });

  it('keeps created_at without a status filter when the server reads the entry index', () => {
    expect(getDefaultSort(new URLSearchParams(), 'stage-index')).toEqual({
      field: 'created_at',
      order: 'DESC',
    });
    expect(
      getDefaultSort(new URLSearchParams(HANDLER_FILTER), 'stage-index'),
    ).toEqual({ field: 'created_at', order: 'DESC' });
  });

  it('keeps created_at when the server scans for the stage columns', () => {
    expect(
      getDefaultSort(new URLSearchParams(STATUS_FILTER), 'stage-columns'),
    ).toEqual({ field: 'created_at', order: 'DESC' });
  });

  it('keeps the transitioned_at default for every view with the legacy indexes', () => {
    expect(getDefaultSort(new URLSearchParams(), 'entry-tables')).toEqual({
      field: 'transitioned_at',
      order: 'DESC',
    });
  });

  it('supports transitioned_at on 1.8.2 only with a status filter', () => {
    for (const transitionSort of ['stage-index', 'stage-columns'] as const) {
      expect(
        supportsTransitionSort(
          new URLSearchParams(STATUS_FILTER),
          transitionSort,
        ),
      ).toBe(true);
      expect(
        supportsTransitionSort(
          new URLSearchParams(HANDLER_FILTER),
          transitionSort,
        ),
      ).toBe(false);
      expect(
        supportsTransitionSort(new URLSearchParams(), transitionSort),
      ).toBe(false);
    }
    expect(
      supportsTransitionSort(
        new URLSearchParams(HANDLER_FILTER),
        'entry-tables',
      ),
    ).toBe(false);
    expect(supportsTransitionSort(new URLSearchParams(), 'entry-tables')).toBe(
      true,
    );
  });

  it('offers transitioned_at only while the transition sort is available, created_at always', () => {
    const transitioned = new URLSearchParams(
      'sort_field=transitioned_at&sort_order=DESC',
    );
    const created = new URLSearchParams('sort_field=created_at&sort_order=ASC');
    expect(isSortValid(transitioned, false)).toBe(false);
    expect(isSortValid(created, false)).toBe(true);
    expect(isSortValid(transitioned, true)).toBe(true);
    expect(isSortValid(created, true)).toBe(true);
  });

  it('falls back from a transitioned_at URL sort when the transition sort is unavailable', () => {
    const transitioned = new URLSearchParams(
      'sort_field=transitioned_at&sort_order=DESC',
    );
    expect(
      deriveSortFromUrl(
        transitioned,
        false,
        getDefaultSort(transitioned, undefined),
      ),
    ).toEqual({ field: 'created_at', order: 'DESC' });
  });

  it('ignores a saved transitioned_at sort when the transition sort is unavailable', () => {
    setUserLastSort({ field: 'transitioned_at', order: 'DESC' });
    expect(getUserLastSort(true)).toEqual({
      field: 'transitioned_at',
      order: 'DESC',
    });
    expect(getUserLastSort(false)).toBeNull();
  });
});
