import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
} from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { BatchOperationDialog } from './BatchOperationDialog';
import { ProgressStore } from './ProgressStore';
import type { BatchState, ProgressState } from './types';

const summary = vi.hoisted(() => ({
  total: 70_000,
  calls: 0,
  gate: undefined as Promise<void> | undefined,
}));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSummaryInvocationsV2: (body: unknown, options: object) =>
    useQuery({
      queryKey: ['/query/v2/invocations/summary', body],
      queryFn: async () => {
        summary.calls += 1;
        await summary.gate;
        return { total: summary.total, isPartial: false };
      },
      ...options,
    }),
}));

vi.mock('./useBatchMutation', () => ({
  useBatchMutation: () => ({
    ...useMutation({ mutationFn: () => new Promise(() => undefined) }),
    pause: vi.fn(),
    resume: vi.fn(),
    isPaused: () => false,
    cancel: vi.fn(),
  }),
}));

const originalGetAnimations = Element.prototype.getAnimations;
const originalScrollTo = Element.prototype.scrollTo;

beforeEach(() => {
  summary.total = 70_000;
  summary.calls = 0;
  summary.gate = undefined;
  Element.prototype.getAnimations = () => [];
  Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal('CSS', { ...globalThis.CSS, escape: (value: string) => value });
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
  focusManager.setFocused(undefined);
  Element.prototype.getAnimations = originalGetAnimations;
  Element.prototype.scrollTo = originalScrollTo;
  vi.unstubAllGlobals();
});

function killState(): BatchState {
  return {
    id: 'batch-1',
    type: 'kill',
    isDialogOpen: true,
    progressStore: new ProgressStore<ProgressState>({
      successful: 0,
      failed: 0,
      total: 0,
      failedInvocationIds: [],
      isFinished: false,
      isError: false,
    }),
    params: {
      filters: [
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['ready', 'backing-off'],
        },
      ],
    },
  };
}

function renderDialog(state: BatchState, queryClient: QueryClient) {
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <BatchOperationDialog
          state={state}
          batchSize={1000}
          onOpenChange={vi.fn()}
          onProgress={vi.fn()}
        />
      ),
    },
  ]);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('BatchOperationDialog', () => {
  it('omits fixed is without hiding operators missing from the schema', async () => {
    const state = killState();
    state.params = {
      filters: [
        {
          field: 'status',
          type: 'STRING_LIST',
          operation: 'IN',
          value: ['ready'],
        },
        {
          field: 'target_service_name',
          type: 'STRING_LIST',
          operation: 'NOT_IN',
          value: ['acme.Cart'],
        },
      ],
      schema: [
        {
          id: 'status',
          type: 'STRING_LIST',
          label: 'Status',
          operations: [{ value: 'IN', label: 'is' }],
        },
        {
          id: 'target_service_name',
          type: 'STRING_LIST',
          label: 'Service',
          operations: [{ value: 'IN', label: 'is' }],
        },
      ],
    };
    renderDialog(state, new QueryClient());
    const status = within((await screen.findByText('Status')).parentElement!);
    expect(status.getByText('ready')).toBeTruthy();
    expect(status.queryByText('is')).toBeNull();
    const service = within(screen.getByText('Service').parentElement!);
    expect(service.getByText('is')).toBeTruthy();
    expect(service.getByText('not')).toBeTruthy();
    expect(service.getByText('acme.Cart')).toBeTruthy();
  });

  it('keeps the confirmed count while the operation runs', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient();
    const state = killState();
    renderDialog(state, queryClient);

    expect(await screen.findByText(/70K invocations/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Kill' }));

    summary.total = 27_620;
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await queryClient.invalidateQueries();
    });

    expect(summary.calls).toBe(1);
    expect(screen.getByText(/70K invocations/)).toBeTruthy();
    expect(state.progressStore.getSnapshot()?.total).toBe(70_000);
  });

  it('keeps the confirmed count when a count started before submit lands during the run', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient();
    const state = killState();
    renderDialog(state, queryClient);

    expect(await screen.findByText(/70K invocations/)).toBeTruthy();

    const gate = Promise.withResolvers<void>();
    summary.gate = gate.promise;
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(summary.calls).toBe(2);

    await user.click(screen.getByRole('button', { name: 'Kill' }));
    summary.total = 27_620;
    gate.resolve();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    expect(screen.getByText(/70K invocations/)).toBeTruthy();
    expect(state.progressStore.getSnapshot()?.total).toBe(70_000);
  });
});
