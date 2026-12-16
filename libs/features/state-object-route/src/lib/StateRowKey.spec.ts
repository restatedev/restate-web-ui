import { expandedStateIds } from './StateRowKey';
import type { StatePreviewResult } from './useStatePreviews';

describe('expandedStateIds', () => {
  it('closes a row whose state was cleared and forgets rows that left the list', () => {
    const states = new Map<string, StatePreviewResult>([
      ['loading', { status: 'loading' }],
      ['cleared', { status: 'empty' }],
    ]);

    expect(
      expandedStateIds(new Set(['loading', 'cleared', 'gone']), states),
    ).toEqual(new Set(['loading']));
  });
});
