import { describe, expect, it } from 'vitest';
import {
  getObjectScope,
  getScopeLocation,
  isScopeName,
  leaveOtherScope,
  omitScopeField,
  scopedBaseUrl,
  showsAllScopes,
  splitScopedBaseUrl,
} from './scope';

const CLOUD = '/accounts/acc_1/environments/env_1';

describe('scoped base URLs', () => {
  it.each([
    ['', 'acme.eu', '/scopes/acme.eu'],
    [CLOUD, 'globex', `${CLOUD}/scopes/globex`],
    [CLOUD, undefined, CLOUD],
  ])('adds the scope to %j', (baseUrl, scope, expected) => {
    expect(scopedBaseUrl(baseUrl, scope)).toBe(expected);
    expect(splitScopedBaseUrl(expected)).toEqual(
      scope ? { baseUrl, scope } : { baseUrl },
    );
  });

  it('does not take another path for a scope', () => {
    expect(splitScopedBaseUrl('/tenants/acme')).toEqual({
      baseUrl: '/tenants/acme',
    });
  });
});

describe('leaveOtherScope', () => {
  it.each([
    ['', 'globex', ''],
    ['/scopes/acme.eu', 'acme.eu', '/scopes/acme.eu'],
    ['/scopes/acme.eu', 'globex', ''],
    [`${CLOUD}/scopes/acme.eu`, undefined, CLOUD],
  ])('%j for %j: %j', (baseUrl, scope, expected) => {
    expect(leaveOtherScope(baseUrl, scope)).toBe(expected);
  });
});

describe('getObjectScope', () => {
  it.each([
    [`${CLOUD}/scopes/acme.eu`, '', 'acme.eu'],
    ['/scopes/acme.eu', '?tab=state', 'acme.eu'],
    ['/scopes/acme.eu', '?scope=globex', 'globex'],
    ['/scopes/acme.eu', '?scope=', ''],
    ['', '?scope=acme.eu', 'acme.eu'],
    ['', '?tab=state', undefined],
  ])('%j with %j: %j', (baseUrl, search, expected) => {
    expect(getObjectScope(baseUrl, search)).toBe(expected);
    expect(getObjectScope(baseUrl, new URLSearchParams(search))).toBe(expected);
  });
});

it('omits the scope field inside a scope only', () => {
  const fields = [{ id: 'scope' }, { id: 'key' }];
  expect(omitScopeField(fields, 'acme.eu')).toEqual([{ id: 'key' }]);
  expect(omitScopeField(fields)).toBe(fields);
});

describe('getScopeLocation', () => {
  it('keeps the page and its filters', () => {
    expect(
      getScopeLocation({
        baseUrl: '',
        pathname: '/invocations',
        search: '?filter_status=x&filter_scope=y',
        scope: 'acme.eu',
      }),
    ).toEqual({
      pathname: '/scopes/acme.eu/invocations',
      search: 'filter_status=x',
    });
  });

  it('replaces and clears the scope', () => {
    const current = {
      baseUrl: `${CLOUD}/scopes/acme.eu`,
      pathname: `${CLOUD}/scopes/acme.eu/services/acme.Cart`,
      search: '',
    };
    expect(getScopeLocation({ ...current, scope: 'globex' }).pathname).toBe(
      `${CLOUD}/scopes/globex/services/acme.Cart`,
    );
    expect(getScopeLocation(current).pathname).toBe(
      `${CLOUD}/services/acme.Cart`,
    );
  });

  it.each([
    ['/invocations/inv_1', '/invocations'],
    ['/virtual-objects/acme.Cart/key', '/virtual-objects'],
    ['/workflows/Signup/run-1', '/workflows'],
    ['/flow-control/vqueues/vq_1', '/flow-control/vqueues'],
  ])('leaves %s, which belongs to one scope, for its list', (page, list) => {
    expect(
      getScopeLocation({
        baseUrl: '/scopes/acme.eu',
        pathname: `/scopes/acme.eu${page}`,
        search: '?command=3',
        scope: 'globex',
      }),
    ).toEqual({ pathname: `/scopes/globex${list}`, search: '' });
  });

  it.each([
    ['a cleared scope', { baseUrl: '/scopes/acme.eu' }, ''],
    [
      'the scope of the page',
      { baseUrl: '', scope: 'acme.eu', keepsPage: true },
      '/scopes/acme.eu',
    ],
  ])('stays on a detail page for %s', (_, { baseUrl, ...target }, expected) => {
    const page = '/virtual-objects/acme.Cart/cart.1';
    expect(
      getScopeLocation({
        baseUrl,
        pathname: `${baseUrl}${page}`,
        search: '?scope=acme.eu',
        ...target,
      }),
    ).toEqual({ pathname: `${expected}${page}`, search: 'scope=acme.eu' });
  });

  it.each([
    ['/virtual-objects/acme.Cart/cart.1', 'tab=state&scope=acme.eu'],
    ['/workflows/acme.Signup/run.1', 'tab=state&scope=acme.eu'],
    ['/invocations/inv_1', 'tab=state'],
  ])('keeps the scope of a path-only address: %s', (pathname, search) => {
    expect(
      getScopeLocation({
        baseUrl: '/scopes/acme.eu',
        pathname: `/scopes/acme.eu${pathname}`,
        search: '?tab=state',
      }),
    ).toEqual({ pathname, search });
  });
});

describe('showsAllScopes', () => {
  it.each([
    ['/overview', false],
    ['/invocations', false],
    ['/services/state', false],
    ['/workflows', false],
    ['/virtual-objects', false],
    ['/flow-control/counters', false],
    ['/flow-control/vqueues/vq_1', false],
    ['/deployments/dp_1/', false],
    ['/introspection', true],
    ['/query-stats', true],
    ['/features', true],
    ['/flow-control/rules/', true],
    ['/manage', true],
    ['/developers/integration', true],
  ])('%s: %s', (page, expected) => {
    expect(showsAllScopes('/scopes/acme', `/scopes/acme${page}`)).toBe(
      expected,
    );
  });
});

describe('isScopeName', () => {
  it.each([
    ['acme.eu', true],
    ['7d9f2c1e-4b6a-4d38-9a51-c0e2f7b8a913', true],
    ['', false],
    ['two words', false],
    ['a/b', false],
    ['a'.repeat(37), false],
  ])('%j: %s', (value, expected) => {
    expect(isScopeName(value)).toBe(expected);
  });
});
