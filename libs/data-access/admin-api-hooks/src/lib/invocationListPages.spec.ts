import { describe, expect, it } from 'vitest';
import {
  mergeInvocationListPages,
  type InvocationListPage,
} from './invocationListPages';

function page(
  ids: string[],
  overrides: Partial<InvocationListPage> = {},
): InvocationListPage {
  return {
    rows: ids.map((id) => ({ id }) as InvocationListPage['rows'][number]),
    limit: 3,
    mode: 'exact',
    isPartial: false,
    ...overrides,
  };
}

describe('mergeInvocationListPages', () => {
  it('reads loaded pages as one list that is capped only when its last page is', () => {
    const first = page(['inv_a', 'inv_b', 'inv_c'], {
      statusChangedInvocationIds: ['inv_b'],
    });
    const full = page(['inv_c', 'inv_d', 'inv_e'], {
      next: { value: '2026-01-01T00:00:00.000Z', ids: ['inv_e'] },
    });
    const last = page(['inv_f'], { statusChangedInvocationIds: ['inv_f'] });

    expect(mergeInvocationListPages({ pages: [first] })).toBe(first);
    expect(mergeInvocationListPages({ pages: [first, full] })).toMatchObject({
      rows: ['inv_a', 'inv_b', 'inv_c', 'inv_d', 'inv_e'].map((id) => ({
        id,
      })),
      limit: 5,
      statusChangedInvocationIds: ['inv_b'],
      next: full.next,
    });
    expect(
      mergeInvocationListPages({ pages: [first, full, last] }),
    ).toMatchObject({
      limit: 8,
      statusChangedInvocationIds: ['inv_b', 'inv_f'],
    });
  });
});
