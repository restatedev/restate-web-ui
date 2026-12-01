import { describe, expect, it } from 'vitest';
import {
  deriveSortFromUrl,
  SORT_NONE,
  type SortSelection,
} from '@restate/features-invocations-route';
import { writeInvocationsTabSort } from './useInvocationsTab';

const NO_SORT: SortSelection = { field: SORT_NONE, order: 'DESC' };
const TRANSITION: SortSelection = { field: 'transitioned_at', order: 'DESC' };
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
