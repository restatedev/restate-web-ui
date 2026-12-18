import { expandedRowIds } from './StateRowKey';

describe('expandedRowIds', () => {
  it('forgets open rows that left the list', () => {
    const open = new Set(['kept', 'gone']);
    expect(expandedRowIds(open, [{ id: 'kept' }, { id: 'new' }])).toEqual(
      new Set(['kept']),
    );
    expect(expandedRowIds(open, [{ id: 'kept' }, { id: 'gone' }])).toBe(open);
  });
});
