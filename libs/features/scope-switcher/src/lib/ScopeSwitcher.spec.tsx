// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PropsWithChildren } from 'react';
import { RouterProvider } from 'react-aria-components';
import { MemoryRouter, useHref, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { splitScopedBaseUrl } from '@restate/util-scope';
import { ScopeSwitcher } from './ScopeSwitcher';

const { useListScopesMock } = vi.hoisted(() => ({
  useListScopesMock: vi.fn(),
}));

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useListScopes: useListScopesMock,
}));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => {
    const { pathname } = useLocation();
    const baseUrl = /^\/scopes\/[^/]+/.exec(pathname)?.[0] ?? '';
    return { baseUrl, scope: splitScopedBaseUrl(baseUrl).scope };
  },
}));

function Address() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}

function Links({ children }: PropsWithChildren) {
  return (
    <RouterProvider navigate={useNavigate()} useHref={useHref}>
      {children}
    </RouterProvider>
  );
}

function renderAt(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Links>
        <ul>
          <ScopeSwitcher />
        </ul>
        <Address />
      </Links>
    </MemoryRouter>,
  );
}

const address = () => screen.getByRole('status', { hidden: true }).textContent;

describe('ScopeSwitcher', () => {
  beforeEach(() => {
    useListScopesMock.mockReturnValue({
      data: {
        scopes: [
          { scope: 'globex', notCompleted: 26 },
          { scope: 'acme.eu', notCompleted: 0 },
        ],
        hasMore: false,
      },
      isPending: false,
      error: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('opens a scope on the same page', async () => {
    const user = userEvent.setup();
    renderAt('/invocations?filter_status=x');
    await user.click(await screen.findByRole('button', { name: /All scopes/ }));
    await user.click(await screen.findByRole('link', { name: 'acme.eu' }));
    await waitFor(() =>
      expect(address()).toBe('/scopes/acme.eu/invocations?filter_status=x'),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not send the listed names to a server that finds routes lazily', async () => {
    const user = userEvent.setup();
    renderAt('/overview');
    await user.click(await screen.findByRole('button', { name: /All scopes/ }));
    const link = await screen.findByRole('link', { name: 'acme.eu' });
    expect(link.dataset['discover']).toBeUndefined();
  });

  it('opens the first match with Enter', async () => {
    const user = userEvent.setup();
    renderAt('/overview');
    await user.click(await screen.findByRole('button', { name: /All scopes/ }));
    await user.keyboard('ACME{Enter}');
    await waitFor(() => expect(address()).toBe('/scopes/acme.eu/overview'));
  });

  it('stays in the scope on Enter without a search', async () => {
    const user = userEvent.setup();
    renderAt('/scopes/globex/overview');
    await user.click(screen.getByRole('button', { name: /globex/ }));
    await screen.findByRole('navigation', { name: 'Scopes' });
    await user.keyboard('{Enter}');
    expect(address()).toBe('/scopes/globex/overview');
  });

  it('moves through the scopes with the arrow keys', async () => {
    const user = userEvent.setup();
    renderAt('/scopes/globex/overview');
    await user.click(screen.getByRole('button', { name: /globex/ }));
    const current = await screen.findByRole('link', { current: true });
    expect(current.textContent).toBe('globex');
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}');
    expect(document.activeElement?.textContent).toBe('acme.eu');
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  });

  it('adds more scopes while the list is scrolled', async () => {
    useListScopesMock.mockReturnValue({
      data: {
        scopes: Array.from({ length: 120 }, (_, index) => ({
          scope: `tenant-${index}`,
          notCompleted: 0,
        })),
        hasMore: false,
      },
      isPending: false,
      error: null,
    });
    const user = userEvent.setup();
    renderAt('/overview');
    await user.click(await screen.findByRole('button', { name: /All scopes/ }));
    const list = await screen.findByRole('navigation', { name: 'Scopes' });
    expect(within(list).getAllByRole('link')).toHaveLength(51);
    fireEvent.scroll(list);
    expect(within(list).getAllByRole('link')).toHaveLength(101);
    fireEvent.scroll(list);
    expect(within(list).getAllByRole('link')).toHaveLength(121);

    list.scrollTop = 900;
    await user.keyboard('tenant');
    expect(list.scrollTop).toBe(0);
    expect(within(list).getAllByRole('link')).toHaveLength(50);
  });

  it('goes back to all scopes', async () => {
    const user = userEvent.setup();
    renderAt('/scopes/acme.eu/overview');
    await user.click(screen.getByRole('link', { name: 'Show all scopes' }));
    await waitFor(() => expect(address()).toBe('/overview'));
    expect(screen.queryByRole('link', { name: 'Show all scopes' })).toBeNull();
  });

  it.each([
    ['/scopes/acme.eu/invocations', false],
    ['/scopes/acme.eu/flow-control/rules', true],
  ])('on %s says that the scope is not applied: %s', (entry, isIgnored) => {
    renderAt(entry);
    expect(Boolean(screen.queryByRole('button', { name: /not applied/ }))).toBe(
      isIgnored,
    );
  });
});
