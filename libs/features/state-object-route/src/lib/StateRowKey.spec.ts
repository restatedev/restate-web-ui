import { expandedStateIds } from './StateRowKey';

describe('expandedStateIds', () => {
  it('closes a row whose state was cleared and forgets rows that left the list', () => {
    expect(
      expandedStateIds(new Set(['loading', 'cleared', 'gone']), [
        { id: 'loading', state: { status: 'loading' } },
        { id: 'cleared', state: { status: 'empty' } },
      ]),
    ).toEqual(new Set(['loading']));
  });
});
