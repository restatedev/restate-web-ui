import { RouterProvider as AriaRouterProvider } from 'react-aria-components';
import type { PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Invocation } from '@restate/data-access-admin-api-spec';
import { TenantInvocations } from './TenantInvocations';

function AriaRouter({ children }: PropsWithChildren) {
  const navigate = useNavigate();
  return (
    <AriaRouterProvider navigate={navigate}>{children}</AriaRouterProvider>
  );
}

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => ({ baseUrl: '/tenants/acme' }),
}));

const hooks = vi.hoisted(() => ({
  list: vi.fn(),
  summary: vi.fn(),
  cancel: vi.fn(),
  batchCancel: vi.fn(),
  resetBatch: vi.fn(),
}));
vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useCancelInvocation: () => ({ mutate: hooks.cancel, reset: vi.fn() }),
  useBatchCancelInvocations: () => ({
    mutate: hooks.batchCancel,
    reset: hooks.resetBatch,
  }),
  useListInvocationsV2: (...args: unknown[]) => {
    const list = hooks.list(...args);
    return { pages: list.data ? [list.data] : undefined, ...list };
  },
  useSummaryInvocationsV2: hooks.summary,
  useGetPausedError: () => ({}),
  useGetTransientError: () => ({}),
}));

const invocation: Invocation = {
  id: 'inv-acme',
  scope: 'acme',
  target: 'Greeter/run',
  target_service_name: 'Greeter',
  target_handler_name: 'run',
  target_service_ty: 'service',
  status: 'running',
  created_at: '2026-09-14T08:00:00Z',
  modified_at: '2026-09-14T08:00:00Z',
  scheduled_at: '2026-09-14T08:00:00Z',
  invoked_by: 'ingress',
};

const originalGetAnimations = Element.prototype.getAnimations;
const originalScrollTo = Element.prototype.scrollTo;
const originalScrollBy = Element.prototype.scrollBy;
beforeEach(() => {
  Element.prototype.getAnimations = () => [];
  Element.prototype.scrollTo = vi.fn();
  Element.prototype.scrollBy = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1600);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(44);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.stubGlobal('CSS', { ...globalThis.CSS, escape: (value: string) => value });
});

afterEach(() => {
  cleanup();
  Element.prototype.getAnimations = originalGetAnimations;
  Element.prototype.scrollTo = originalScrollTo;
  Element.prototype.scrollBy = originalScrollBy;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function renderInvocations(initialEntry: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider
        router={createMemoryRouter(
          [
            {
              path: '*',
              element: (
                <AriaRouter>
                  <TenantInvocations scope="acme" />
                </AriaRouter>
              ),
            },
          ],
          {
            initialEntries: [initialEntry],
          },
        )}
      />
    </QueryClientProvider>,
  );
}

function rowActions(id: string) {
  const row = screen
    .getByRole('link', { name: id })
    .closest<HTMLElement>('[role=row]');
  if (!row) throw new Error(`Row ${id} was not rendered`);
  return within(row).getByRole('button', { name: 'Actions' });
}

describe('TenantInvocations', () => {
  it('keeps filters and links scoped and refreshes manually', async () => {
    const user = userEvent.setup();
    const refreshList = vi.fn();
    const refreshSummary = vi.fn();
    hooks.summary.mockReturnValue({ refetch: refreshSummary });
    hooks.list.mockReturnValue({
      data: { rows: [invocation], limit: 50 },
      dataUpdatedAt: Date.now(),
      refetch: refreshList,
    });
    renderInvocations(
      '/tenants/acme/invocations?service=Greeter&status=running',
    );
    expect(screen.getByText('acme')).toBeTruthy();
    expect(hooks.list.mock.lastCall?.[0]).toMatchObject({
      mode: { type: 'exact' },
      filters: [
        { field: 'scope', value: 'acme' },
        { field: 'target_service_name', value: 'Greeter' },
        { field: 'status', value: ['running'] },
      ],
    });
    expect(
      (await screen.findByRole('link', { name: 'inv-acme' })).getAttribute(
        'href',
      ),
    ).toBe('/tenants/acme/invocations/inv-acme?service=Greeter');
    expect(screen.getAllByText('Modified at').length).toBeGreaterThan(0);
    await user.hover(rowActions('inv-acme'));
    expect(screen.getByRole('link', { name: /Cancel/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Open.*handler/ })).toBeNull();
    expect(screen.queryByText('SCOPE')).toBeNull();
    expect(hooks.list.mock.lastCall?.[1]).toMatchObject({
      refetchInterval: false,
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    });
    expect(hooks.summary.mock.lastCall?.[0].filters).not.toContainEqual(
      expect.objectContaining({ field: 'status' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Refresh invocations' }),
    );
    expect(refreshList).toHaveBeenCalledTimes(1);
    expect(refreshSummary).toHaveBeenCalledTimes(1);
    await user.click(
      screen.getByRole('button', { name: 'Edit Service filter' }),
    );
    const input = await screen.findByRole('textbox');
    await user.clear(input);
    await user.type(input, 'Checkout');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(input.isConnected).toBe(false));
    expect(hooks.list.mock.lastCall?.[0].filters).toContainEqual(
      expect.objectContaining({
        field: 'target_service_name',
        value: 'Greeter',
      }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Edit Service filter' }),
    );
    const edited = await screen.findByRole('textbox');
    await user.clear(edited);
    await user.type(edited, 'Checkout{Enter}');
    await waitFor(() =>
      expect(hooks.list.mock.lastCall?.[0].filters).toContainEqual({
        field: 'target_service_name',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'Checkout',
      }),
    );
    expect(hooks.list.mock.lastCall?.[0].filters).toContainEqual({
      field: 'scope',
      type: 'STRING',
      operation: 'EQUALS',
      value: 'acme',
    });
  });
  it('moves away from the pagination trigger before refreshing a multi-page snapshot', async () => {
    const scrollTo = vi
      .spyOn(window, 'scrollTo')
      .mockImplementation(() => undefined);
    const refetch = vi.fn();
    const rows = [invocation, { ...invocation, id: 'inv-next' }];
    hooks.summary.mockReturnValue({ refetch: vi.fn() });
    hooks.list.mockReturnValue({
      data: { rows, limit: 2 },
      pages: rows.map((row) => ({ rows: [row], limit: 1 })),
      dataUpdatedAt: Date.now(),
      refetch,
    });
    renderInvocations('/tenants/acme/invocations');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Refresh invocations' }),
    );
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'continues a short batch under the same tenant filters (retry=%s)',
    async (retry) => {
      const user = userEvent.setup();
      const fetchNextPage = vi.fn();
      hooks.summary.mockReturnValue({});
      hooks.list.mockReturnValue({
        data: { rows: [invocation], limit: 50 },
        dataUpdatedAt: Date.now(),
        fetchNextPage,
        hasNextPage: true,
        isFetchNextPageError: retry,
        error: retry ? new Error('Try later') : null,
      });
      renderInvocations(
        '/tenants/acme/invocations?service=Greeter&status=running',
      );
      expect(
        await screen.findByRole('link', { name: 'inv-acme' }),
      ).toBeTruthy();
      expect(screen.queryByText(/Narrow your filters/)).toBeNull();
      await user.click(
        screen.getByRole('button', { name: retry ? 'Try again' : 'Load more' }),
      );
      expect(fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
      expect(hooks.list.mock.lastCall?.[0].filters).toMatchObject([
        { field: 'scope', value: 'acme' },
        { field: 'target_service_name', value: 'Greeter' },
        { field: 'status', value: ['running'] },
      ]);
    },
  );

  it('does not reapply a discarded Service when Status is set during loading', async () => {
    const user = userEvent.setup();
    hooks.summary.mockReturnValue({ refetch: vi.fn() });
    hooks.list.mockReturnValue({ isLoading: true, refetch: vi.fn() });
    renderInvocations('/tenants/acme/invocations');

    await user.click(
      screen.getByRole('button', { name: 'Edit Service filter' }),
    );
    await user.type(await screen.findByRole('textbox'), 'acme.Cart');
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByText('acme.Cart')).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Edit Status filter' }),
    );
    await user.click(
      await screen.findByRole('menuitemcheckbox', { name: 'Running' }),
    );
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(hooks.list.mock.lastCall?.[0].filters).toMatchObject([
        { field: 'scope', value: 'acme' },
        { field: 'status', value: ['running'] },
      ]),
    );
  });

  it('cancels an invocation after confirmation', async () => {
    const user = userEvent.setup();
    hooks.summary.mockReturnValue({ refetch: vi.fn() });
    hooks.list.mockReturnValue({
      data: { rows: [invocation], limit: 50 },
      dataUpdatedAt: Date.now(),
      refetch: vi.fn(),
    });
    renderInvocations(
      '/tenants/acme/invocations?service=Checkout&status=running',
    );
    await user.hover(rowActions('inv-acme'));
    await user.click(screen.getByRole('link', { name: /Cancel/ }));
    expect(
      await screen.findByRole('heading', { name: 'Cancel Invocation' }),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(hooks.cancel).toHaveBeenCalledWith({
      parameters: { path: { invocation_id: 'inv-acme' } },
    });
  });
  it('changes status tabs while preserving the service and scope', async () => {
    const user = userEvent.setup();
    hooks.summary.mockReturnValue({ refetch: vi.fn() });
    hooks.list.mockReturnValue({
      data: { rows: [invocation], limit: 50 },
      dataUpdatedAt: Date.now(),
      refetch: vi.fn(),
    });
    renderInvocations(
      '/tenants/acme/invocations?service=Checkout&status=running',
    );
    await user.click(screen.getByRole('radio', { name: /^Completed/ }));
    await waitFor(() =>
      expect(hooks.list.mock.lastCall?.[0].filters).toContainEqual({
        field: 'status',
        type: 'STRING_LIST',
        operation: 'IN',
        value: ['succeeded', 'failed', 'cancelled', 'killed'],
      }),
    );
    await user.click(screen.getByRole('radio', { name: /^All statuses/ }));
    await waitFor(() =>
      expect(hooks.list.mock.lastCall?.[0].filters).not.toContainEqual(
        expect.objectContaining({ field: 'status' }),
      ),
    );
    expect(hooks.list.mock.lastCall?.[0].filters).toEqual([
      { field: 'scope', type: 'STRING', operation: 'EQUALS', value: 'acme' },
      {
        field: 'target_service_name',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'Checkout',
      },
    ]);
  });
  it('clears the selection when a filter changes', async () => {
    const user = userEvent.setup();
    hooks.summary.mockReturnValue({ refetch: vi.fn() });
    const rows = [invocation, { ...invocation, id: 'inv-acme-2' }];
    hooks.list.mockImplementation((request: unknown) => ({
      queryKey: [request],
      data: { rows, limit: 50 },
      dataUpdatedAt: Date.now(),
      refetch: vi.fn(),
    }));
    renderInvocations('/tenants/acme/invocations?status=running');
    const isLastRowSelected = async () => {
      const grid = screen.getByRole('grid', { name: 'Tenant invocations' });
      const checkbox = (await within(grid).findAllByRole('checkbox')).at(-1);
      if (!checkbox) throw new Error('Missing row selection checkbox');
      return { checkbox, isChecked: (checkbox as HTMLInputElement).checked };
    };
    await user.click((await isLastRowSelected()).checkbox);
    expect((await isLastRowSelected()).isChecked).toBe(true);

    await user.click(screen.getByRole('radio', { name: /^All statuses/ }));
    await waitFor(async () =>
      expect((await isLastRowSelected()).isChecked).toBe(false),
    );
  });
  it.each([
    [false, true],
    [true, true],
    [false, false],
  ])(
    'confirms batch actions for selected=%s filtered=%s with the correct targets',
    async (selectRows, filtered) => {
      const user = userEvent.setup();
      hooks.summary.mockReturnValue({
        data: { total: 2, stageBuckets: [], statusBuckets: [] },
        isFetchedAfterMount: true,
        refetch: vi.fn(),
      });
      hooks.list.mockReturnValue({
        data: {
          rows: [invocation, { ...invocation, id: 'inv-acme-2' }],
          limit: 50,
        },
        dataUpdatedAt: Date.now(),
        refetch: vi.fn(),
      });
      renderInvocations(
        `/tenants/acme/invocations${filtered ? '?service=Greeter&status=running' : ''}`,
      );
      const grid = screen.getByRole('grid', { name: 'Tenant invocations' });
      if (selectRows) {
        const checkboxes = await within(grid).findAllByRole('checkbox');
        const lastCheckbox = checkboxes.at(-1);
        if (!lastCheckbox) throw new Error('Missing row selection checkbox');
        await user.click(lastCheckbox);
      }
      const batchActions = screen
        .getAllByRole('button', { name: /^Actions/ })
        .find((button) => !grid.contains(button));
      if (!batchActions) throw new Error('Missing batch Actions button');
      await user.click(batchActions);
      await user.click(await screen.findByRole('menuitem', { name: /Cancel/ }));
      expect(
        await screen.findByRole('heading', { name: 'Cancel Invocations' }),
      ).toBeTruthy();
      const dialog = within(screen.getByRole('dialog'));
      expect(dialog.queryByText('scope')).toBeNull();
      expect(dialog.queryByText('acme')).toBeNull();
      expect(dialog.queryByText('target_service_name')).toBeNull();
      expect(dialog.queryByText('[]')).toBeNull();
      if (!selectRows) {
        expect(dialog.getByText('Service')).toBeTruthy();
        expect(dialog.getByText('Status')).toBeTruthy();
        if (filtered) {
          expect(dialog.getByText('Greeter')).toBeTruthy();
          expect(dialog.getByText('Running')).toBeTruthy();
        } else {
          expect(dialog.getAllByText('Any')).toHaveLength(2);
        }
      }
      expect(hooks.batchCancel).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Confirm' }));
      const request = hooks.batchCancel.mock.lastCall?.[0];
      if (selectRows) {
        expect(request.body).toEqual({ invocationIds: ['inv-acme-2'] });
      } else {
        expect(request.body.filters).toEqual(
          expect.arrayContaining([
            {
              field: 'scope',
              type: 'STRING',
              operation: 'EQUALS',
              value: 'acme',
            },
            ...(filtered
              ? [
                  {
                    field: 'target_service_name',
                    type: 'STRING',
                    operation: 'EQUALS',
                    value: 'Greeter',
                  },
                  {
                    field: 'status',
                    type: 'STRING_LIST',
                    operation: 'IN',
                    value: ['running'],
                  },
                ]
              : []),
          ]),
        );
      }
    },
  );
});
