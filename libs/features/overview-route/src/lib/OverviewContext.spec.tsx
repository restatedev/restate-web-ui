import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OverviewProvider, useOverviewContext } from './OverviewContext';

const { useOverviewDataMock } = vi.hoisted(() => ({
  useOverviewDataMock: vi.fn(),
}));

vi.mock('./useOverviewData', () => ({
  useOverviewData: useOverviewDataMock,
}));

vi.mock('@restate/features-restate-context', () => ({
  useRestateContext: () => ({ baseUrl: 'http://localhost:9070' }),
}));

describe('OverviewProvider', () => {
  beforeEach(() => {
    useOverviewDataMock.mockReset();
    useOverviewDataMock.mockReturnValue({
      isSummaryLoading: false,
      isSummaryError: false,
      appliedFilters: [],
    });
  });

  it.each([
    ['/', false],
    ['/?view=services', false],
    ['/?view=deployments', true],
    ['/?view=handlers', false],
  ])('sets deployment status loading for %s', (entry, enabled) => {
    const queryClient = new QueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[entry]}>
          <OverviewProvider>
            <div />
          </OverviewProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(useOverviewDataMock).toHaveBeenCalledWith({
      deploymentStatusEnabled: enabled,
    });
  });

  it('opens old handler-tab URLs on Services', () => {
    const queryClient = new QueryClient();

    function ModeProbe() {
      return <div>{useOverviewContext().mode}</div>;
    }

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/?view=handlers']}>
          <OverviewProvider>
            <ModeProbe />
          </OverviewProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('services')).toBeTruthy();
  });

  it.each([
    [true, 'due:descending', 'due'],
    [true, 'oldest_wait:ascending', 'oldest_wait'],
    [false, 'due:descending', 'created_at'],
  ])(
    'with the new Overview set to %s sorts ?serviceSort=%s by %s',
    (showsNewOverview, sort, column) => {
      useOverviewDataMock.mockReturnValue({
        isSummaryLoading: false,
        appliedFilters: [],
        showsNewOverview,
      });
      function SortProbe() {
        return (
          <div>{useOverviewContext().resolvedServiceSortDescriptor.column}</div>
        );
      }

      render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[`/?serviceSort=${sort}`]}>
            <OverviewProvider>
              <SortProbe />
            </OverviewProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(screen.getByText(column)).toBeTruthy();
    },
  );

  it('keeps the typed search when the URL catches up later and follows Back', async () => {
    function SearchProbe() {
      const { filter, setFilter } = useOverviewContext();
      return (
        <input
          aria-label="Search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      );
    }
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <OverviewProvider>
              <SearchProbe />
            </OverviewProvider>
          ),
        },
      ],
      { initialEntries: ['/?search=old'] },
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const input = screen.getByRole<HTMLInputElement>('textbox');
    expect(input.value).toBe('old');
    fireEvent.change(input, { target: { value: 'pipe' } });
    await act(() => router.navigate('/?search=pi', { replace: true }));
    expect(input.value).toBe('pipe');
    await act(() => router.navigate('/?search=other'));
    expect(input.value).toBe('other');
    await act(() => router.navigate(-1));
    expect(input.value).toBe('pi');
  });
});
