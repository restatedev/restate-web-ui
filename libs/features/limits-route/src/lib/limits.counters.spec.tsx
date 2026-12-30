import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { limitCounters } from './limits.counters';

const list = vi.hoisted(() => vi.fn());

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useListLimitRules: () => ({ data: { rules: [] }, refetch: vi.fn() }),
  useListUserLimits: list,
}));

beforeEach(() => {
  const page = { limits: [], hasMore: false, fetchedAt: 100 };
  list.mockReturnValue({
    data: page,
    pages: [page],
    queryKey: ['counters'],
    error: null,
    refetch: vi.fn(),
  });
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
  vi.unstubAllGlobals();
});

function openPage(search: string) {
  const router = createMemoryRouter(
    [{ path: '/flow-control/counters', Component: limitCounters.Component }],
    { initialEntries: [`/flow-control/counters${search}`] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

it.each(['', '?rule=all'])('lists every counter for "%s"', (search) => {
  openPage(search);
  expect(list.mock.lastCall?.[0].includeUnlimited).toBe(true);
  expect(screen.getByText('No active limit counters')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Clear/ })).toBeNull();
});

it('returns to every counter after clearing the rule filter', async () => {
  const router = openPage('?rule=any');
  expect(list.mock.lastCall?.[0].includeUnlimited).toBe(false);
  fireEvent.click(screen.getByText('Clear filters'));
  await waitFor(() =>
    expect(list.mock.lastCall?.[0].includeUnlimited).toBe(true),
  );
  expect(router.state.location.search).toBe('');
});
