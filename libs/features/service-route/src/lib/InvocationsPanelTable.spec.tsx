import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  DEPLOYMENT_INVOCATION_COLUMNS,
  SERVICE_INVOCATION_COLUMNS,
} from './InvocationsPanelTable';
import { useInvocationsTab } from './useInvocationsTab';
import { InvocationsTab } from './InvocationsTab';

const list = vi.hoisted(() => vi.fn());
const server = vi.hoisted(() => ({ hasEntryIndexes: true }));
const summaryCount = vi.hoisted(() => ({
  value: undefined as { count: number; isPartial: boolean } | undefined,
}));
const fetchNextPage = vi.fn();
const refreshSummary = vi.fn();

vi.mock('@restate/features-batch-operations', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-batch-operations')
  >()),
  InvocationBatchActions: () => null,
}));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useInvocationTransitionSort: () => 'stage-index',
  useHasInvocationEntryIndexes: () => server.hasEntryIndexes,
  useListInvocationsV2: list,
}));

vi.mock('@restate/features-invocations-route', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-invocations-route')
  >()),
  useInvocationSummary: () => ({
    byStage: [],
    byStatus: [
      { name: 'paused', statuses: ['paused'], count: 2 },
      { name: 'succeeded', statuses: ['succeeded'], count: 4 },
    ],
    isBreakdownError: () => false,
    matchingCount: summaryCount.value,
    refresh: refreshSummary,
    isBreakdownLoading: () => false,
  }),
  useInvocationFilterSchema: () => ({ schema: [] }),
}));

const row = { id: 'inv_1', created_at: '2026-09-10T18:15:00Z' };
const firstPage = { rows: [row], limit: 1, fetchedAt: 100 };
const ready = {
  data: firstPage,
  pages: [firstPage],
  queryKey: ['invocations'],
  hasNextPage: true,
  isFetching: false,
  isFetchingNextPage: false,
  isFetchNextPageError: false,
  error: null,
  fetchNextPage,
  refetch: vi.fn(),
  dataUpdatedAt: 100,
};

let reachBoundary: VoidFunction | undefined;

beforeEach(() => {
  list.mockReturnValue(ready);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe(element: Element) {
        if (element.getAttribute('data-batch-banner') === 'next') {
          reachBoundary = () =>
            this.callback(
              [{ isIntersecting: true } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
        }
      }
      disconnect = vi.fn();
      unobserve = vi.fn();
    },
  );
});

afterEach(() => {
  reachBoundary = undefined;
  server.hasEntryIndexes = true;
  summaryCount.value = undefined;
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function Table({ deployment }: { deployment: boolean }) {
  const field = deployment ? 'deployment' : 'target_service_name';
  const tab = useInvocationsTab(
    [{ field, type: 'STRING_LIST', operation: 'IN', value: ['Payments'] }],
    { enabled: true, isActive: true },
  );
  const columns = deployment
    ? DEPLOYMENT_INVOCATION_COLUMNS
    : SERVICE_INVOCATION_COLUMNS;
  return (
    <InvocationsTab
      ariaLabel="Embedded invocations"
      columns={columns.filter(
        (column) => column.id === 'id' || column.id === 'created_at',
      )}
      invocationsTab={tab}
      emptyDescription="No matches."
    />
  );
}

function panel(deployment = false, search = '') {
  const client = new QueryClient();
  const view = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/${search}`]}>
        <Table deployment={deployment} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const result = render(view());
  return () => result.rerender(view());
}

it.each([false, true])(
  'uses an exact cursor query and toggles Created at in deployment=%s',
  (deployment) => {
    panel(deployment);
    const header = within(
      screen.getByRole('grid', { name: 'Embedded invocations columns' }),
    );
    const created = header.getByRole('columnheader', { name: /Created at/ });
    expect(created.getAttribute('aria-sort')).toBe('descending');
    expect(list.mock.lastCall?.[0]).toMatchObject({
      filters: [
        {
          field: deployment ? 'deployment' : 'target_service_name',
          value: ['Payments'],
        },
      ],
      sort: { field: 'created_at', order: 'DESC' },
      mode: { type: 'exact' },
    });
    expect(list.mock.lastCall?.[1].onFetchStart).toBe(refreshSummary);
    fireEvent.click(created);
    expect(list.mock.lastCall?.[0].sort.order).toBe('ASC');
    const link = screen.getByRole('link', { name: 'View in Invocations' });
    const params = new URL(link.getAttribute('href')!, 'https://localhost')
      .searchParams;
    expect(params.get('sort_order')).toBe('ASC');
    expect(
      params.has(
        deployment ? 'filter_deployment' : 'filter_target_service_name',
      ),
    ).toBe(true);
    fireEvent.click(created);
    expect(list.mock.lastCall?.[0].sort.order).toBe('DESC');
  },
);

it('loads the next page on scroll, keeps rows on failure, and retries just that page', async () => {
  const rerender = panel();
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  expect(reachBoundary).toBeDefined();
  reachBoundary?.();
  expect(fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
  list.mockReturnValue({
    ...ready,
    isFetching: true,
    isFetchingNextPage: true,
  });
  rerender();
  expect(screen.getByRole('link', { name: 'inv_1' })).toBeTruthy();
  expect(screen.getByText(/Loading rows/)).toBeTruthy();
  list.mockReturnValue({
    ...ready,
    isFetchNextPageError: true,
    error: new Error('Second page failed'),
  });
  rerender();
  expect(screen.getByRole('link', { name: 'inv_1' })).toBeTruthy();
  expect(screen.getByText(/Second page failed/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(fetchNextPage).toHaveBeenCalledTimes(2);
  const more = {
    ...firstPage,
    rows: [{ ...row, id: 'inv_2' }],
    fetchedAt: 200,
  };
  list.mockReturnValue({
    ...ready,
    data: { rows: [row, ...more.rows], limit: 2 },
    pages: [firstPage, more],
    hasNextPage: false,
  });
  rerender();
  expect(await screen.findByRole('link', { name: 'inv_2' })).toBeTruthy();
  expect(screen.queryByText(/Second page failed/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh invocations' }));
  expect(ready.refetch).toHaveBeenCalledOnce();
  expect(fetchNextPage).toHaveBeenCalledTimes(2);
});

it.each([false, true])(
  'preserves the scope and order while filtering deployment=%s by status',
  async (deployment) => {
    panel(deployment);
    const filters = within(
      screen.getByRole('complementary', { name: 'Filters' }),
    );
    const field = deployment ? 'deployment' : 'target_service_name';
    const linkParams = () =>
      new URL(
        screen
          .getByRole('link', { name: 'View in Invocations' })
          .getAttribute('href')!,
        'https://localhost',
      ).searchParams;
    fireEvent.click(
      within(
        screen.getByRole('grid', { name: 'Embedded invocations columns' }),
      ).getByRole('columnheader', { name: /Created at/ }),
    );
    fireEvent.click(filters.getByRole('checkbox', { name: /^Paused/ }));
    await waitFor(() =>
      expect(JSON.parse(linkParams().get('filter_status') ?? 'null')).toEqual({
        operation: 'IN',
        value: ['paused'],
      }),
    );
    fireEvent.click(filters.getByRole('checkbox', { name: /^Succeeded/ }));
    await waitFor(() =>
      expect(list.mock.lastCall?.[0]).toMatchObject({
        filters: [
          { field, value: ['Payments'] },
          { field: 'status', operation: 'IN', value: ['paused', 'succeeded'] },
        ],
        sort: { field: 'created_at', order: 'ASC' },
      }),
    );
    await waitFor(() =>
      expect(JSON.parse(linkParams().get('filter_status')!)).toEqual({
        operation: 'IN',
        value: ['paused', 'succeeded'],
      }),
    );
    fireEvent.click(
      filters.getByRole('button', { name: 'Clear status filters' }),
    );
    await waitFor(() => expect(linkParams().has('filter_status')).toBe(false));
    expect(list.mock.lastCall?.[0].filters).toHaveLength(1);
    expect(linkParams().has('filter_' + field)).toBe(true);
    expect(linkParams().get('sort_order')).toBe('ASC');
  },
);

it('samples by default without entry indexes and reads everything after choosing Complete', async () => {
  const sampled = { ...firstPage, mode: 'sampled', isPartial: true };
  server.hasEntryIndexes = false;
  list.mockReturnValue({
    ...ready,
    data: sampled,
    pages: [sampled],
    hasNextPage: false,
  });
  panel();
  expect(list.mock.lastCall?.[0]).toMatchObject({
    sort: { field: 'created_at', order: 'DESC' },
    mode: { type: 'sampled', sampleSize: 1_000_000 },
  });
  expect(screen.getByText(/Choose Complete in the Scan menu/)).toBeTruthy();
  expect(screen.getByText('Run a complete scan to load more')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Scan, partial scan' }));
  fireEvent.click(
    await screen.findByRole('menuitemradio', { name: /^Complete/ }),
  );
  await waitFor(() =>
    expect(list.mock.lastCall?.[0].mode).toEqual({ type: 'exact' }),
  );
  expect(
    new URL(
      screen
        .getByRole('link', { name: 'View in Invocations' })
        .getAttribute('href')!,
      'https://localhost',
    ).searchParams.get('scan'),
  ).toBe('complete');
});

it('drops the partial notice once the sample holds every match and hides Scan with entry indexes', () => {
  const sampled = {
    ...firstPage,
    limit: 250,
    mode: 'sampled',
    isPartial: true,
  };
  server.hasEntryIndexes = false;
  summaryCount.value = { count: 1, isPartial: false };
  list.mockReturnValue({
    ...ready,
    data: sampled,
    pages: [sampled],
    hasNextPage: false,
  });
  const rerender = panel();
  expect(screen.queryByText(/partial scan/)).toBeNull();
  const empty = { ...sampled, rows: [] };
  summaryCount.value = { count: 3, isPartial: false };
  list.mockReturnValue({
    ...ready,
    data: empty,
    pages: [empty],
    hasNextPage: false,
  });
  rerender();
  expect(screen.getByText('No matches in the partial scan')).toBeTruthy();
  server.hasEntryIndexes = true;
  rerender();
  expect(screen.queryByRole('button', { name: /Scan/ })).toBeNull();
});

it('drops the picked status when the empty list clears its filters', () => {
  const emptyPage = { rows: [], limit: 1, fetchedAt: 100 };
  list.mockReturnValue({
    ...ready,
    data: emptyPage,
    pages: [emptyPage],
    hasNextPage: false,
  });
  const status = JSON.stringify({ operation: 'IN', value: ['paused'] });
  panel(false, `?filter_status=${encodeURIComponent(status)}`);
  expect(screen.getByText('No invocations match these filters')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getByText('No invocations yet')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
});
