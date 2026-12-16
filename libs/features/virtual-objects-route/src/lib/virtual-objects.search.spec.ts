import { toVirtualObjectSort } from './virtual-objects.search';

describe('toVirtualObjectSort', () => {
  it('follows the column header', () => {
    expect(
      toVirtualObjectSort({ column: 'inbox', direction: 'ascending' }),
    ).toEqual({ field: 'inbox', order: 'ASC' });
  });

  it('goes back to the latest activity when a header clears its sort', () => {
    expect(toVirtualObjectSort(undefined)).toEqual({
      field: 'last_enqueued_at',
      order: 'DESC',
    });
  });
});
