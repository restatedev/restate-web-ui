import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scope } from './Scope';
import { ScopedChipGroup } from './ScopedChipGroup';
import type { ScopeLinkFrom } from './useScopeLink';

const { context, isFlagOn } = vi.hoisted(() => ({
  context: { baseUrl: '', scope: undefined as string | undefined },
  isFlagOn: vi.fn(),
}));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => context,
}));
vi.mock('@restate/util-feature-flag', () => ({
  useIsFeatureFlagEnabled: isFlagOn,
}));

function scopeHref(address: string, linkFrom?: ScopeLinkFrom) {
  render(
    <MemoryRouter initialEntries={[address]}>
      <Scope value="acme.eu" linkFrom={linkFrom} />
    </MemoryRouter>,
  );
  return screen
    .queryByRole('link', { name: 'Show only scope acme.eu' })
    ?.getAttribute('href');
}

describe('a scope that can be picked', () => {
  beforeEach(() => {
    isFlagOn.mockReturnValue(true);
    Object.assign(context, { baseUrl: '', scope: undefined });
  });
  afterEach(cleanup);

  it('opens the same list inside the scope', () => {
    expect(
      scopeHref('/invocations?filter_status=x&filter_scope=y', 'list'),
    ).toBe('/scopes/acme.eu/invocations?filter_status=x');
  });

  it('keeps the page of an object that belongs to the scope', () => {
    const page = '/virtual-objects/acme.Cart/cart.1?scope=acme.eu';
    expect(scopeHref(page, 'own-page')).toBe(`/scopes/acme.eu${page}`);
  });

  it.each([
    ['a page of something else', '/invocations/inv_1'],
    ['a page that shows all scopes', '/introspection'],
  ])('is no link on %s', (_, address) => {
    expect(scopeHref(address, 'list')).toBeUndefined();
  });

  it('is no link when it is already picked', () => {
    Object.assign(context, { baseUrl: '/scopes/acme.eu', scope: 'acme.eu' });
    expect(scopeHref('/scopes/acme.eu/invocations', 'list')).toBeUndefined();
  });

  it('is no link with the flag off, or where nobody asked for one', () => {
    expect(scopeHref('/invocations')).toBeUndefined();
    cleanup();
    isFlagOn.mockReturnValue(false);
    expect(scopeHref('/invocations', 'list')).toBeUndefined();
  });

  it.each([
    [true, ['/scopes/acme.eu/virtual-objects', '/cart']],
    [false, ['/cart']],
  ])('sits next to the link of its row, flag %s', (flag, hrefs) => {
    isFlagOn.mockReturnValue(flag);
    render(
      <MemoryRouter initialEntries={['/virtual-objects']}>
        <ScopedChipGroup scope="acme.eu" density="tight" href="/cart">
          cart.1
        </ScopedChipGroup>
      </MemoryRouter>,
    );
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(hrefs);
    expect(links.at(-1)?.textContent).toContain('cart.1');
  });
});
