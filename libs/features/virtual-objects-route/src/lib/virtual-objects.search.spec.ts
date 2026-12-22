import {
  readVirtualObjectSort,
  toVirtualObjectSort,
  withVirtualObjectSort,
} from './virtual-objects.search';

describe('toVirtualObjectSort', () => {
  it('follows the column header', () => {
    expect(
      toVirtualObjectSort({
        column: 'last_enqueued_at',
        direction: 'ascending',
      }),
    ).toEqual({ field: 'last_enqueued_at', order: 'ASC' });
  });

  it('sorts the inbox from the largest only', () => {
    const ascending = new URLSearchParams({
      sort_field: 'inbox',
      sort_order: 'ASC',
    });

    expect(
      toVirtualObjectSort({ column: 'inbox', direction: 'ascending' }),
    ).toEqual({ field: 'inbox', order: 'DESC' });
    expect(readVirtualObjectSort(ascending)).toEqual({
      field: 'inbox',
      order: 'DESC',
    });
    expect(
      readVirtualObjectSort(
        withVirtualObjectSort(new URLSearchParams(), {
          field: 'inbox',
          order: 'ASC',
        }),
      ),
    ).toEqual({ field: 'inbox', order: 'DESC' });
  });

  it('goes back to the latest activity when a header clears its sort', () => {
    expect(toVirtualObjectSort(undefined)).toEqual({
      field: 'last_enqueued_at',
      order: 'DESC',
    });
  });
});
