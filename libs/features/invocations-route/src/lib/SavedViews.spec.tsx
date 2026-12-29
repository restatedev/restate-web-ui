import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { MAX_SAVED_VIEWS } from '@restate/ui-saved-views';
import { InvocationsSavedViews } from './SavedViews';

const onAnalyticsEvent = vi.fn();
let scope: string | undefined;

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useInvocationTransitionSort: () => 'entry-tables',
}));

vi.mock('./useSchema', () => ({
  useSchema: () => ({ schema: [] }),
}));

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRestateContext: () => ({ baseUrl: '', scope, onAnalyticsEvent }),
}));

const PAYMENTS = new URLSearchParams([
  [
    'filter_target_service_name',
    JSON.stringify({ operation: 'IN', value: ['Payments'] }),
  ],
  ['sort_field', 'created_at'],
  ['sort_order', 'DESC'],
]);

function renderViews(
  search: URLSearchParams,
  scan: 'partial' | 'complete' = 'partial',
) {
  const router = createMemoryRouter(
    [
      {
        path: '/invocations',
        element: (
          <InvocationsSavedViews searchParams={search} baseUrl="" scan={scan} />
        ),
      },
    ],
    { initialEntries: [`/invocations?${search}`] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

describe('InvocationsSavedViews', () => {
  beforeEach(() => {
    localStorage.clear();
    scope = undefined;
    onAnalyticsEvent.mockClear();
  });

  it('offers saving custom filters directly beside the views picker', async () => {
    const user = renderViews(PAYMENTS);
    const save = screen.getByRole('button', { name: 'Save view' });
    expect(screen.getByRole('button', { name: 'Views' })).toBeTruthy();
    await user.tab();
    expect(document.activeElement).toBe(save);
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Save view' });
    await user.click(within(dialog).getByRole('button', { name: 'Save view' }));
    expect(onAnalyticsEvent).toHaveBeenCalledWith('saved_view_created', {
      views: 1,
      from_shared_link: false,
    });
  });

  it('keeps the picker free of duplicate save actions for custom filters', async () => {
    const user = renderViews(PAYMENTS);
    await user.click(screen.getByRole('button', { name: 'Views' }));
    const picker = await screen.findByRole('dialog');
    expect(within(picker).queryByRole('button', { name: /Save/ })).toBeNull();
    expect(within(picker).getByRole('button', { name: 'All' })).toBeTruthy();
  });

  it('shows the shared view name before saving a local copy', async () => {
    const user = renderViews(new URLSearchParams('view_name=Checkout'));
    expect(screen.getByRole('button', { name: 'Save view' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Views' }));
    const picker = await screen.findByRole('dialog');
    expect(within(picker).getByText('Shared view')).toBeTruthy();
    expect(within(picker).getByText('Checkout')).toBeTruthy();
  });

  it('lets a full picker update a view but prevents another copy', async () => {
    const views = Array.from({ length: MAX_SAVED_VIEWS }, (_, index) => ({
      id: String(index),
      name: `Payments ${index}`,
      value: `${PAYMENTS}&scan=partial`,
      createdAt: index + 1,
    }));
    localStorage.setItem(
      'invocations-saved-views',
      JSON.stringify({ '': views }),
    );
    const user = renderViews(
      new URLSearchParams(`${PAYMENTS}&view=0`),
      'complete',
    );
    await user.click(
      screen.getByRole('button', { name: /Payments 0.*unsaved changes/ }),
    );
    const copy = await screen.findByRole('button', {
      name: 'Save as new view…',
    });
    expect(copy.hasAttribute('disabled')).toBe(true);
    const update = screen.getByRole('button', { name: 'Save changes' });
    expect(update.hasAttribute('disabled')).toBe(false);
  });

  it('reports an opened view', async () => {
    localStorage.setItem(
      'invocations-saved-views',
      JSON.stringify({
        '': [
          {
            id: 'pay',
            name: 'Payments',
            value: `${PAYMENTS}&scan=partial`,
            createdAt: 1,
          },
        ],
      }),
    );
    const user = renderViews(new URLSearchParams());
    expect(screen.queryByRole('button', { name: 'Save view' })).toBeNull();
    await user.click(
      document.querySelector('[data-saved-views-trigger]') as HTMLElement,
    );
    await user.click(await screen.findByRole('button', { name: /Payments/ }));
    expect(onAnalyticsEvent).toHaveBeenCalledWith('saved_view_opened', {
      views: 1,
      is_default: false,
    });
  });

  it('keeps the scope of a view when saving changes inside that scope', async () => {
    const pinned = new URLSearchParams(PAYMENTS);
    const pinnedScope = JSON.stringify({
      operation: 'EQUALS',
      value: 'acme.eu',
    });
    pinned.set('filter_scope', pinnedScope);
    localStorage.setItem(
      'invocations-saved-views',
      JSON.stringify({
        '': [
          {
            id: 'pay',
            name: 'Payments',
            value: `${pinned}&scan=partial`,
            createdAt: 1,
          },
        ],
      }),
    );
    scope = 'acme.eu';
    const user = renderViews(
      new URLSearchParams(`${PAYMENTS}&view=pay`),
      'complete',
    );
    await user.click(
      screen.getByRole('button', { name: /Payments.*unsaved changes/ }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Save changes' }),
    );
    const [saved] = JSON.parse(
      localStorage.getItem('invocations-saved-views') ?? '{}',
    )[''];
    const value = new URLSearchParams(saved.value);
    expect(value.get('scan')).toBe('complete');
    expect(value.get('filter_scope')).toBe(pinnedScope);
  });

  it('keeps a status narrowing out of saved changes', async () => {
    localStorage.setItem(
      'invocations-saved-views',
      JSON.stringify({
        '': [
          {
            id: 'pay',
            name: 'Payments',
            value: `${PAYMENTS}&scan=partial`,
            createdAt: 1,
          },
        ],
      }),
    );
    const search = new URLSearchParams(PAYMENTS);
    search.set(
      'filter_status',
      JSON.stringify({ operation: 'IN', value: ['paused'] }),
    );
    search.set('view', 'pay');
    const user = renderViews(search, 'complete');
    await user.click(
      screen.getByRole('button', { name: /Payments.*unsaved changes/ }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Save changes' }),
    );
    const [saved] = JSON.parse(
      localStorage.getItem('invocations-saved-views') ?? '{}',
    )[''];
    const value = new URLSearchParams(saved.value);
    expect(value.get('scan')).toBe('complete');
    expect(value.has('filter_status')).toBe(false);
  });

  it('saves a status narrowing as a new view', async () => {
    localStorage.setItem(
      'invocations-saved-views',
      JSON.stringify({
        '': [
          {
            id: 'pay',
            name: 'Payments',
            value: `${PAYMENTS}&scan=partial`,
            createdAt: 1,
          },
        ],
      }),
    );
    const search = new URLSearchParams(`${PAYMENTS}&scan=partial`);
    search.set(
      'filter_status',
      JSON.stringify({ operation: 'IN', value: ['paused'] }),
    );
    search.set('view', 'pay');
    const user = renderViews(search);
    await user.click(
      document.querySelector('[data-saved-views-trigger]') as HTMLElement,
    );
    await user.click(
      await screen.findByRole('button', { name: 'Save as new view…' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Save view' });
    expect(dialog.textContent).toContain('The original view stays unchanged.');
    await user.click(within(dialog).getByRole('button', { name: 'Save view' }));
    const views = JSON.parse(
      localStorage.getItem('invocations-saved-views') ?? '{}',
    )[''];
    expect(views).toHaveLength(2);
    expect(new URLSearchParams(views[1].value).has('filter_status')).toBe(true);
  });
});
