import { describe, expect, it } from 'vitest';
import { getScopeFilterAction, removeScopeFilter } from './scopeFilterParam';

function params(operation?: string, value?: unknown) {
  const result = new URLSearchParams('filter_status=x');
  if (operation) {
    result.set('filter_scope', JSON.stringify({ operation, value }));
  }
  return result;
}

describe('scope filter in the address of a scoped list', () => {
  it.each([
    ['no filter', params(), 'acme.eu', 'keep'],
    ['the same scope', params('EQUALS', 'acme.eu'), 'acme.eu', 'remove'],
    ['another scope', params('EQUALS', 'globex'), 'acme.eu', 'leave-scope'],
    [
      'a negated scope',
      params('NOT_EQUALS', 'acme.eu'),
      'acme.eu',
      'leave-scope',
    ],
    ['no scope selected', params('EQUALS', 'globex'), undefined, 'keep'],
  ])('with %s', (_, search, scope, action) => {
    expect(getScopeFilterAction(search, scope)).toBe(action);
  });

  it('removes only the scope filter', () => {
    const search = params('EQUALS', 'acme.eu');
    removeScopeFilter(search);
    expect(search.toString()).toBe('filter_status=x');
  });
});
