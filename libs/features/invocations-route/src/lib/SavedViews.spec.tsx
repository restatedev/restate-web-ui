import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { InvocationsSavedViews } from './SavedViews';

const onAnalyticsEvent = vi.fn();

vi.mock('@restate/data-access-admin-api-hooks', () => ({
  useInvocationTransitionSort: () => 'entry-tables',
  useSummaryInvocationsV2: () => ({ data: undefined }),
}));

vi.mock('./useSchema', () => ({
  useSchema: () => ({ schema: [] }),
}));

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRestateContext: () => ({ baseUrl: '', onAnalyticsEvent }),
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
    onAnalyticsEvent.mockClear();
  });

  it('reports a saved view', async () => {
    const user = renderViews(PAYMENTS);
    await user.click(screen.getByRole('button', { name: 'Save view' }));
    const dialog = screen.getByRole('dialog', { name: 'Save view' });
    await user.click(
      Array.from(dialog.querySelectorAll('button')).find(
        (button) => button.textContent === 'Save view',
      ) as HTMLButtonElement,
    );
    expect(onAnalyticsEvent).toHaveBeenCalledWith('saved_view_created', {
      views: 1,
      from_shared_link: false,
    });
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
    await user.click(
      document.querySelector('[data-saved-views-trigger]') as HTMLElement,
    );
    await user.click(await screen.findByRole('button', { name: /Payments/ }));
    expect(onAnalyticsEvent).toHaveBeenCalledWith('saved_view_opened', {
      views: 1,
      is_default: false,
    });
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
    await user.click(screen.getByRole('button', { name: 'Save' }));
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
    const dialog = screen.getByRole('dialog', { name: 'Save view' });
    await user.click(
      Array.from(dialog.querySelectorAll('button')).find(
        (button) => button.textContent === 'Save view',
      ) as HTMLButtonElement,
    );
    const views = JSON.parse(
      localStorage.getItem('invocations-saved-views') ?? '{}',
    )[''];
    expect(views).toHaveLength(2);
    expect(new URLSearchParams(views[1].value).has('filter_status')).toBe(true);
  });
});
