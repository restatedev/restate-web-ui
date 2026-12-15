import { act, render, screen } from '@testing-library/react';
import { IconName } from '@restate/ui-icons';
import { registerTransientQueryParams } from '@restate/util-panel';
import {
  createMemoryRouter,
  type InitialEntry,
  Outlet,
  RouterProvider,
} from 'react-router';
import { Breadcrumbs, type BreadcrumbsVariant } from './Breadcrumbs';
import {
  BreadcrumbsProvider,
  useBreadcrumbs,
  useResourceListCrumb,
} from './BreadcrumbsProvider';
import { getListSearch } from './store';
import type { PageDefinition } from './types';

const pages: PageDefinition[] = [
  {
    pattern: '/invocations',
    kind: 'list',
    resource: 'invocations',
    label: 'Invocations',
    icon: IconName.Invocation,
  },
  {
    pattern: '/invocations/:id',
    kind: 'detail',
    currentOnly: true,
    resource: 'invocations',
    label: (params) => params['id'] ?? '',
    icon: IconName.Invocation,
  },
  {
    pattern: '/services',
    kind: 'list',
    resource: 'services',
    label: 'Services',
    icon: IconName.Box,
  },
  {
    pattern: '/services/:service',
    kind: 'detail',
    resource: 'services',
    label: (params) => params['service'] ?? '',
    icon: IconName.Box,
  },
];

function TrailProbe() {
  const crumbs = useBreadcrumbs();
  const list = useResourceListCrumb();
  return (
    <div data-testid="trail" data-resource-list={list?.href}>
      {crumbs
        .map((crumb) => `${crumb.label}${crumb.isCurrent ? '*' : ''}`)
        .join(' / ')}
    </div>
  );
}

function createTestRouter(
  initialPath: InitialEntry = '/invocations',
  testPages = pages,
  variant?: BreadcrumbsVariant,
) {
  return createMemoryRouter(
    [
      {
        element: (
          <BreadcrumbsProvider pages={testPages}>
            <TrailProbe />
            <Breadcrumbs variant={variant} />
            <Outlet />
          </BreadcrumbsProvider>
        ),
        children: [
          { path: '/invocations', element: null },
          { path: '/invocations/:id', element: null },
          { path: '/services', element: null },
          { path: '/services/:service', element: null },
          { path: '/features', element: null },
        ],
      },
    ],
    { initialEntries: [initialPath] },
  );
}

async function navigate(
  router: ReturnType<typeof createTestRouter>,
  to: string | number,
) {
  await act(async () => {
    await (typeof to === 'number' ? router.navigate(to) : router.navigate(to));
  });
}

function trail() {
  return screen.getByTestId('trail').textContent;
}

describe('BreadcrumbsProvider', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('should show the list and the current page while navigating', async () => {
    const router = createTestRouter();
    render(<RouterProvider router={router} />);
    expect(trail()).toBe('Invocations*');

    await navigate(router, '/invocations/inv-1');
    expect(trail()).toBe('Invocations / inv-1*');

    await navigate(router, '/invocations/inv-2');
    expect(trail()).toBe('Invocations / inv-2*');
  });

  it('keeps the filtered service path while following calls and going back', async () => {
    const list = '/services?filter_type=workflow';
    const service = '/services/Checkout?tab=handlers';
    const router = createTestRouter(list);
    const { unmount } = render(<RouterProvider router={router} />);
    await navigate(router, service);
    await navigate(router, '/invocations/inv-1');
    await navigate(router, '/invocations/inv-2');

    expect(trail()).toBe('Services / Checkout / inv-2*');
    expect(
      screen.getByRole('link', { name: 'Services' }).getAttribute('href'),
    ).toBe(list);
    expect(
      screen.getByRole('link', { name: 'Checkout' }).getAttribute('href'),
    ).toBe(service);
    expect(screen.queryByText('inv-1')).toBeNull();
    expect(screen.getByTitle('inv-2').getAttribute('aria-current')).toBe(
      'page',
    );

    await navigate(router, '/invocations');
    await navigate(router, -1);
    expect(trail()).toBe('Services / Checkout / inv-2*');
    await navigate(router, -1);
    expect(trail()).toBe('Services / Checkout / inv-1*');
    await navigate(router, 1);
    expect(trail()).toBe('Services / Checkout / inv-2*');

    unmount();
    const reloaded = createTestRouter(router.state.location);
    render(<RouterProvider router={reloaded} />);
    expect(trail()).toBe('Services / Checkout / inv-2*');
  });

  it('should reset on list pages', async () => {
    const router = createTestRouter();
    render(<RouterProvider router={router} />);
    await navigate(router, '/invocations/inv-1');
    await navigate(router, '/services');
    expect(trail()).toBe('Services*');
  });

  it('should follow back and forward navigation', async () => {
    const router = createTestRouter();
    render(<RouterProvider router={router} />);
    await navigate(router, '/invocations/inv-1');
    await navigate(router, '/invocations/inv-2');
    await navigate(router, '/services');

    await navigate(router, -1);
    expect(trail()).toBe('Invocations / inv-2*');
    await navigate(router, -1);
    expect(trail()).toBe('Invocations / inv-1*');
    await navigate(router, 1);
    expect(trail()).toBe('Invocations / inv-2*');
  });

  it('should keep the query params the list was left with in the list crumb href', async () => {
    const router = createTestRouter();
    render(<RouterProvider router={router} />);
    await navigate(
      router,
      '/invocations?filter_status=running&sort_field=modified_at',
    );
    await navigate(router, '/invocations/inv-1');

    const listLink = screen.getByRole('link', { name: /Invocations/ });
    expect(listLink.getAttribute('href')).toBe(
      '/invocations?filter_status=running&sort_field=modified_at',
    );
  });

  it('stores filters without dialog params for lists with a trailing slash', async () => {
    registerTransientQueryParams('confirm-test');
    const router = createTestRouter(
      '/invocations/?filter_status=paused&confirm-test=inv-1',
    );
    render(<RouterProvider router={router} />);
    expect(getListSearch('/invocations')).toBe('?filter_status=paused');
    await navigate(router, '/invocations/inv-1');
    expect(
      screen.getByRole('link', { name: 'Invocations' }).getAttribute('href'),
    ).toBe('/invocations?filter_status=paused');
  });

  it('recovers the saved list query on direct entry after visiting another list', async () => {
    const router = createTestRouter('/invocations?filter_status=running');
    const { unmount } = render(<RouterProvider router={router} />);
    await navigate(router, '/invocations/inv-1');
    await navigate(router, '/services');
    await navigate(router, '/invocations/inv-2');
    expect(trail()).toBe('Services / inv-2*');
    expect(screen.getByTestId('trail').getAttribute('data-resource-list')).toBe(
      '/invocations?filter_status=running',
    );
    unmount();

    render(<RouterProvider router={createTestRouter('/invocations/inv-3')} />);
    expect(
      screen.getByRole('link', { name: /Invocations/ }).getAttribute('href'),
    ).toBe('/invocations?filter_status=running');
  });

  it('should render custom crumb content configured for a page type', async () => {
    const customPages = pages.map((page) =>
      page.kind === 'detail'
        ? {
            ...page,
            Content: ({ crumb }: { crumb: { label: string } }) => (
              <span data-testid="custom-crumb">{crumb.label}!</span>
            ),
          }
        : page,
    );
    const router = createTestRouter('/invocations', customPages);
    render(<RouterProvider router={router} />);
    await navigate(router, '/invocations/inv-1');
    expect(screen.getByTestId('custom-crumb').textContent).toBe('inv-1!');
  });

  it('should put the list before a detail page on direct entry', () => {
    const router = createTestRouter('/invocations/inv-9');
    render(<RouterProvider router={router} />);
    expect(trail()).toBe('Invocations / inv-9*');
    const link = screen.getByRole('link', { name: 'Invocations' });
    expect(link.querySelector('[data-location-section]')?.textContent).toBe(
      'Invocations',
    );
    expect(screen.getByTitle('inv-9').getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('should clear the trail on unclassified pages', async () => {
    const router = createTestRouter();
    render(<RouterProvider router={router} />);
    await navigate(router, '/features');
    expect(trail()).toBe('');
  });
});

describe.each(['flat', 'back'] as const)(
  'Breadcrumbs %s variant',
  (variant) => {
    beforeEach(() => {
      window.sessionStorage.clear();
    });

    it('keeps the filtered list link and the current ID after a cross-page visit', async () => {
      const router = createTestRouter(
        '/invocations?filter_status=paused',
        pages,
        variant,
      );
      render(<RouterProvider router={router} />);
      await navigate(router, '/invocations/inv-2');
      await navigate(router, '/services/Checkout');
      expect(trail()).toBe('Invocations / Checkout*');
      await navigate(router, '/invocations/inv-1');
      expect(trail()).toBe('Invocations / Checkout / inv-1*');

      const listLink = screen.getByRole('link', { name: 'Invocations' });
      expect(listLink.querySelector('svg')).toBeTruthy();
      expect(listLink.getAttribute('href')).toBe(
        '/invocations?filter_status=paused',
      );
      const links = screen.getAllByRole('link');
      expect(links).toHaveLength(2);
      for (const link of links) {
        expect(link.querySelector('[data-chip-root]')).toBeTruthy();
      }
      expect(screen.queryByRole('link', { name: 'inv-1' })).toBeNull();
      const currentLabel = screen.getByText('inv-1');
      const currentCrumb = currentLabel.closest('[aria-current="page"]');
      expect(currentCrumb).toBeTruthy();
      if (variant === 'back') {
        expect(currentCrumb?.classList.contains('sr-only')).toBe(true);
        expect(currentCrumb?.querySelector('[data-crumb-label]')).toBeNull();
      } else {
        expect(currentCrumb?.getAttribute('title')).toBe('inv-1');
        expect(currentCrumb?.querySelector('[data-chip]')).toBeNull();
        expect(currentCrumb?.querySelector('svg')).toBeTruthy();
        expect(currentCrumb?.querySelector('[data-crumb-label]')).toBe(
          currentLabel,
        );
      }
    });
  },
);
