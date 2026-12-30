import { describe, expect, it } from 'vitest';
import { getScopeOptions, sortScopeNames } from './scopeOptions';

const names = ['acme.eu', 'acme.us', 'eu', 'EU', 'globex'];

describe('sortScopeNames', () => {
  it('sorts by name and reads digits as numbers', () => {
    const scopes = ['t-10', 'globex', 't-9', 'acme'].map((scope) => ({
      scope,
    }));
    expect(sortScopeNames(scopes)).toEqual(['acme', 'globex', 't-9', 't-10']);
  });
});

describe('getScopeOptions', () => {
  it.each([
    ['', names],
    [' ACME ', ['acme.eu', 'acme.us']],
    ['eu', ['eu', 'acme.eu', 'EU']],
    ['EU', ['EU', 'acme.eu', 'eu']],
    ['Globex', ['globex']],
    ['initech', []],
  ])('for %j shows %j', (query, expected) => {
    expect(getScopeOptions(names, query, true).options).toEqual(expected);
  });

  it.each([
    ['initech', false, 'initech'],
    ['initech', true, undefined],
    ['globex', false, undefined],
    ['not a scope', false, undefined],
    ['', false, undefined],
  ])(
    'for %j with a complete list %s offers to open %s',
    (query, isComplete, typedScope) => {
      expect(getScopeOptions(names, query, isComplete).typedScope).toBe(
        typedScope,
      );
    },
  );
});
