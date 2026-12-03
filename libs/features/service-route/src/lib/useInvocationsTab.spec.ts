import { describe, expect, it } from 'vitest';
import {
  deriveSortFromUrl,
  SORT_NONE,
  type SortSelection,
} from '@restate/features-invocations-route';
import {
  getInvocationsPageParams,
  getInvocationsTabDefaultSort,
  writeInvocationsTabSort,
} from './useInvocationsTab';

const NO_SORT: SortSelection = { field: SORT_NONE, order: 'DESC' };
const TRANSITION: SortSelection = { field: 'transitioned_at', order: 'DESC' };
const CREATED: SortSelection = { field: 'created_at', order: 'DESC' };
const STATUS = `filter_status=${encodeURIComponent(
  JSON.stringify({ operation: 'IN', value: ['failed'] }),
)}`;

function pick(
  search: string,
  defaultSort: SortSelection,
  change: (current: SortSelection) => SortSelection,
) {
  const current = deriveSortFromUrl(
    new URLSearchParams(search),
    true,
    defaultSort,
  );
  const next = writeInvocationsTabSort(
    new URLSearchParams(search),
    change(current),
    defaultSort,
  );
  return {
    url: [next.get('sort_field'), next.get('sort_order')],
    shown: deriveSortFromUrl(next, true, defaultSort),
  };
}

describe('invocations tab sort', () => {
  it('keeps No sorting when the transition sort is the default', () => {
    expect(
      pick(STATUS, TRANSITION, (current) => ({ ...current, field: SORT_NONE })),
    ).toEqual({ url: [SORT_NONE, null], shown: NO_SORT });
  });

  it('flips the default transition sort to ascending', () => {
    expect(
      pick(STATUS, TRANSITION, (current) => ({ ...current, order: 'ASC' })),
    ).toEqual({
      url: ['transitioned_at', 'ASC'],
      shown: { field: 'transitioned_at', order: 'ASC' },
    });
  });

  it('keeps No sorting when created_at is the default', () => {
    expect(
      pick(STATUS, CREATED, (current) => ({ ...current, field: SORT_NONE })),
    ).toEqual({ url: [SORT_NONE, null], shown: NO_SORT });
  });

  it('leaves No sorting out of the URL when it is the default', () => {
    expect(
      pick('', NO_SORT, (current) => ({ ...current, field: SORT_NONE })),
    ).toEqual({ url: [null, null], shown: NO_SORT });
  });

  it('writes a picked sort when nothing is sorted by default', () => {
    expect(
      pick('', NO_SORT, (current) => ({ ...current, field: 'created_at' })),
    ).toEqual({
      url: ['created_at', 'DESC'],
      shown: { field: 'created_at', order: 'DESC' },
    });
  });
});

describe('invocations tab default sort', () => {
  it('sorts by created_at once a status is picked where V2 reads the entry indexes', () => {
    expect(getInvocationsTabDefaultSort('stage-index', true, true)).toEqual(
      CREATED,
    );
    expect(getInvocationsTabDefaultSort('stage-index', false, false)).toEqual(
      NO_SORT,
    );
  });

  it('sorts nothing where every sort is a full scan', () => {
    for (const transitionSort of ['stage-columns', undefined] as const) {
      for (const hasStatus of [true, false]) {
        expect(
          getInvocationsTabDefaultSort(transitionSort, hasStatus, hasStatus),
        ).toEqual(NO_SORT);
      }
    }
  });

  it('keeps the legacy index default where its filters allow it', () => {
    expect(getInvocationsTabDefaultSort('entry-tables', true, false)).toEqual(
      TRANSITION,
    );
    expect(getInvocationsTabDefaultSort('entry-tables', false, false)).toEqual(
      NO_SORT,
    );
  });
});

describe('invocations page link', () => {
  it('carries No sorting when the tab is unsorted', () => {
    const params = getInvocationsPageParams([], undefined);
    expect([params.get('sort_field'), params.get('sort_order')]).toEqual([
      SORT_NONE,
      null,
    ]);
  });

  it('carries the tab sort', () => {
    const params = getInvocationsPageParams([], {
      field: 'created_at',
      order: 'DESC',
    });
    expect([params.get('sort_field'), params.get('sort_order')]).toEqual([
      'created_at',
      'DESC',
    ]);
  });
});
