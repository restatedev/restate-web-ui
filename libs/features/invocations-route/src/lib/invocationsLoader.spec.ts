// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ClientLoaderFunctionArgs } from 'react-router';
import { useInvocationsLastQuery } from '@restate/util-sidebar-nav';
import { invocations } from './invocations.route';

const scopeIs = (value: string) =>
  `filter_scope=${encodeURIComponent(JSON.stringify({ operation: 'EQUALS', value }))}`;

function open(address: string) {
  const url = new URL(address, 'http://localhost');
  const response = invocations.clientLoader({
    request: new Request(url),
  } as ClientLoaderFunctionArgs);
  const location = response?.headers.get('location');
  return location ? new URL(location, url) : url;
}

function rememberFilters(search: string) {
  const { result } = renderHook(() => useInvocationsLastQuery());
  result.current.saveLastQuery(new URLSearchParams(search));
}

describe('invocations loader inside a scope', () => {
  afterEach(() => {
    rememberFilters('');
    cleanup();
  });

  it('leaves the scope for a filter on another one', () => {
    const { pathname, searchParams } = open(
      `/scopes/acme.eu/invocations?${scopeIs('globex')}`,
    );
    expect(pathname).toBe('/invocations');
    expect(searchParams.get('filter_scope')).toContain('globex');
  });

  it('drops a filter on the same scope', () => {
    const { pathname, searchParams } = open(
      `/scopes/acme.eu/invocations?${scopeIs('acme.eu')}`,
    );
    expect(pathname).toBe('/scopes/acme.eu/invocations');
    expect(searchParams.has('filter_scope')).toBe(false);
  });

  it.each([
    ['/scopes/acme.eu/invocations', false],
    ['/invocations', true],
  ])('going back to %s restores the scope filter: %s', (path, restored) => {
    rememberFilters(`filter_status=x&${scopeIs('globex')}`);
    const { pathname, searchParams } = open(`${path}?restore=1`);
    expect(pathname).toBe(path);
    expect(searchParams.get('filter_status')).toBe('x');
    expect(searchParams.has('filter_scope')).toBe(restored);
  });
});
