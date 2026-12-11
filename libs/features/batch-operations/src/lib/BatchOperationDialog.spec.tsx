import { act, cleanup, render, screen } from '@testing-library/react';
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

const summary = vi.hoisted(() => ({ total: 70_000, calls: 0 }));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSummaryInvocationsV2: (body: unknown, options: object) =>
    useQuery({
      queryKey: ['/query/v2/invocations/summary', body],
      queryFn: async () => {
        summary.calls += 1;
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

describe('BatchOperationDialog', () => {
  it('keeps the confirmed count while the operation runs', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient();
    const state = killState();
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
});
