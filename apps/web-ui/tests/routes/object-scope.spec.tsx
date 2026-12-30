import { BreadcrumbsProvider } from '@restate/features-breadcrumbs';
import { EditState } from '@restate/features-edit-state';
import {
  RestateContextProvider,
  useRestateContext,
} from '@restate/features-restate-context';
import { setQueryClient } from '@restate/util-react-query';
import { scopedBaseUrl } from '@restate/util-scope';
import {
  VirtualObjectsSidebarItem,
  WorkflowsSidebarItem,
} from '@restate/util-sidebar-nav';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import VirtualObjectInstance from '../../app/routes/virtual-object-instance';
import WorkflowRun from '../../app/routes/workflow-run';

vi.mock('@restate/ui-editor', () => ({ Editor: () => null }));

const PAGES = [
  {
    path: '/virtual-objects/acme.Cart/cart.1',
    service: 'acme.Cart',
    key: 'cart.1',
    ty: 'VirtualObject',
    kind: 'Virtual Object',
  },
  {
    path: '/workflows/acme.Signup/run.1',
    service: 'acme.Signup',
    key: 'run.1',
    ty: 'Workflow',
    kind: 'Workflow',
  },
];
const ADDRESSES = [
  { base: '/scopes/acme.eu', search: '', scope: 'acme.eu' },
  { base: '/scopes/acme.eu', search: '&scope=acme.eu', scope: 'acme.eu' },
  { base: '/scopes/acme.eu', search: '&scope=globex', scope: 'globex' },
  { base: '', search: '&scope=globex', scope: 'globex' },
  { base: '', search: '', scope: undefined },
];
const CASES = PAGES.flatMap((page) =>
  ADDRESSES.map((address) => ({
    ...page,
    scope: address.scope,
    address: `${address.base}${page.path}?tab=state${address.search}`,
  })),
);

let stateQueries: string[];
let saves: unknown[];

async function fetchStub(input: Request | string, init?: RequestInit) {
  const request = new Request(input, init);
  const { pathname } = new URL(request.url);
  if (pathname.endsWith('/state')) {
    saves.push(await request.json());
    return new Response(null, { status: 202 });
  }
  if (pathname === '/query') {
    const { query } = (await request.json()) as { query: string };
    if (query.includes('FROM state')) {
      stateQueries.push(query);
      return Response.json({ rows: [{ key: 'a', value: '31' }] });
    }
    return Response.json({
      rows: query.includes('FROM sys_invocation')
        ? [{ id: 'inv_1', status: 'running', target: '' }]
        : [],
    });
  }
  if (pathname === '/version') {
    return Response.json({ version: '1.8.1', features: [] });
  }
  const page = PAGES.find(({ service }) => pathname === `/services/${service}`);
  return page
    ? Response.json({
        name: page.service,
        ty: page.ty,
        handlers: [{ name: 'run', ty: page.ty }],
      })
    : Response.json({}, { status: pathname === '/health' ? 200 : 404 });
}

function Sidebar() {
  const { baseUrl } = useRestateContext();
  return (
    <ul aria-label="Sidebar">
      <VirtualObjectsSidebarItem baseUrl={baseUrl} />
      <WorkflowsSidebarItem baseUrl={baseUrl} />
    </ul>
  );
}

function renderAt(address: string) {
  const scope = /^\/scopes\/([^/]+)/.exec(address)?.[1];
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  setQueryClient(queryClient);
  const router = createMemoryRouter(
    [
      {
        path: scopedBaseUrl('', scope) || '/',
        element: (
          <RestateContextProvider
            adminBaseUrl="http://localhost:9070"
            scope={scope}
          >
            <EditState>
              <BreadcrumbsProvider patternPrefix={scopedBaseUrl('', scope)}>
                <Sidebar />
                <Outlet />
              </BreadcrumbsProvider>
            </EditState>
          </RestateContextProvider>
        ),
        children: [
          {
            path: 'virtual-objects/:service/:key',
            Component: VirtualObjectInstance,
          },
          { path: 'workflows/:service/:workflowId', Component: WorkflowRun },
        ],
      },
    ],
    { initialEntries: [address] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const originalGetAnimations = Element.prototype.getAnimations;

beforeEach(() => {
  stateQueries = [];
  saves = [];
  Element.prototype.getAnimations = () => [];
  vi.stubGlobal('fetch', vi.fn(fetchStub));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
});

afterEach(() => {
  cleanup();
  Element.prototype.getAnimations = originalGetAnimations;
  vi.unstubAllGlobals();
});

it.each(CASES)(
  '$address shows and edits the state of scope $scope',
  async ({ address, path, service, key, kind, scope }) => {
    const name = `${service} / ${key}`;
    const label = scope ? `Scope ${scope} · ${name}` : name;
    renderAt(address);

    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading.textContent).toBe(`${kind} ${label}`);
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByTitle(
        label,
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByRole('list', { name: 'Sidebar' }))
        .getByRole('link', { current: 'page' })
        .getAttribute('href'),
    ).toBe(
      `${scopedBaseUrl('', scope === 'acme.eu' ? scope : undefined)}${path}${scope ? `?scope=${scope}` : ''}`,
    );

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const save = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Save',
    });
    await waitFor(() => expect(save.disabled).toBe(false));
    await user.click(save);

    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]).toEqual({
      object_key: key,
      ...(scope && { scope }),
      version: expect.any(String),
      new_state: { a: '1' },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(stateQueries).not.toHaveLength(0);
    for (const query of stateQueries) {
      expect(query).toContain(scope ? `scope = '${scope}'` : 'scope IS NULL');
    }
  },
);
