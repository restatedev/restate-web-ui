import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  focusManager,
  onlineManager,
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
  mutate: vi.fn(),
  isPartial: false,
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
        return { total: summary.total, isPartial: summary.isPartial };
      },
      ...options,
    }),
}));

vi.mock('./useBatchMutation', () => ({
  useBatchMutation: () => ({
    ...useMutation({ mutationFn: summary.mutate }),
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
  summary.isPartial = false;
  summary.mutate
    .mockReset()
    .mockImplementation(() => new Promise(() => undefined));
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
  onlineManager.setOnline(true);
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
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('BatchOperationDialog', () => {
  it('shows a filter for a missing scope', async () => {
    const state = killState();
    state.params = {
      filters: [{ field: 'scope', type: 'NULL', operation: 'IS' }],
    };
    renderDialog(state, new QueryClient());
    const scope = within((await screen.findByText('scope')).parentElement!);
    expect(scope.getByText('is')).toBeTruthy();
    expect(scope.getByText('null')).toBeTruthy();
  });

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

  it('blocks submission while loading and when the exact filter intersection is empty', async () => {
    const gate = Promise.withResolvers<void>();
    summary.gate = gate.promise;
    summary.total = 0;
    const state = killState();
    state.params = {
      filters: [
        { field: 'id', type: 'STRING', operation: 'EQUALS', value: 'inv_1' },
        {
          field: 'target_service_key',
          type: 'STRING',
          operation: 'EQUALS',
          value: 'other',
        },
      ],
    };
    renderDialog(state, new QueryClient());
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Kill',
    });
    expect(submit.disabled).toBe(true);
    fireEvent.submit(submit.form!);
    gate.resolve();
    expect(
      await screen.findByText('No invocations match your criteria.'),
    ).toBeTruthy();
    expect(submit.disabled).toBe(true);
    fireEvent.submit(submit.form!);
    expect(summary.mutate).not.toHaveBeenCalled();
  });

  it('prevents submission if the count request fails', async () => {
    const gate = Promise.withResolvers<void>();
    summary.gate = gate.promise;
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    renderDialog(killState(), client);
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Kill',
    });
    gate.reject(new Error('Cannot count invocations'));
    expect(
      await screen.findByText(/Could not verify which invocations match/),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Loading invocation count')).toBeNull();
    expect(submit.disabled).toBe(true);
    fireEvent.submit(submit.form!);
    expect(summary.mutate).not.toHaveBeenCalled();
  });

  it('keeps a zero lower bound distinct from a confirmed empty result', async () => {
    summary.total = 0;
    summary.isPartial = true;
    renderDialog(killState(), new QueryClient());
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Kill',
    });
    await waitFor(() => expect(submit.disabled).toBe(false));
    expect(
      screen.queryByText('No invocations match your criteria.'),
    ).toBeNull();
  });

  it('keeps an offline restart unsubmitted until the user confirms after reconnecting', async () => {
    const state = killState();
    state.type = 'restart-as-new';
    renderDialog(state, new QueryClient());
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Restart',
    });
    await waitFor(() => expect(submit.disabled).toBe(false));
    act(() => onlineManager.setOnline(false));
    expect(await screen.findByText(/Reconnect before starting/)).toBeTruthy();
    expect(submit.disabled).toBe(true);
    fireEvent.submit(submit.form!);
    expect(screen.queryByText(/outcome is unknown/)).toBeNull();
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(submit.disabled).toBe(false));
    expect(summary.mutate).not.toHaveBeenCalled();
    await userEvent.setup().click(submit);
    await waitFor(() => expect(summary.mutate).toHaveBeenCalledOnce());
  });

  it('does not resubmit a restart after a page fails with an uncertain outcome', async () => {
    const user = userEvent.setup();
    const state = killState();
    state.type = 'restart-as-new';
    summary.total = 2000;
    const pageTwo = Promise.withResolvers<void>();
    summary.mutate.mockReturnValue(pageTwo.promise);
    renderDialog(state, new QueryClient());
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Restart',
    });
    await waitFor(() => expect(submit.disabled).toBe(false));
    act(() => {
      fireEvent.submit(submit.form!);
      fireEvent.submit(submit.form!);
    });
    await waitFor(() => expect(summary.mutate).toHaveBeenCalledTimes(1));
    expect(submit.disabled).toBe(true);
    act(() => state.progressStore.update({ successful: 1000 }));
    pageTwo.reject(new Error('Lost response'));
    expect(await screen.findByText(/outcome is unknown/)).toBeTruthy();
    expect(submit.disabled).toBe(true);
    await user.click(submit);
    fireEvent.submit(submit.form!);
    expect(summary.mutate).toHaveBeenCalledTimes(1);
    expect(state.progressStore.getSnapshot()?.successful).toBe(1000);
  });

  it('waits for a fresh count when reopening the same scope', async () => {
    const client = new QueryClient();
    const first = renderDialog(killState(), client);
    expect(await screen.findByText(/70K invocations/)).toBeTruthy();
    first.unmount();

    const gate = Promise.withResolvers<void>();
    summary.gate = gate.promise;
    summary.total = 21;
    renderDialog(killState(), client);
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Kill',
    });
    expect(summary.calls).toBe(2);
    expect(submit.disabled).toBe(true);
    expect(screen.queryByText(/70K invocations/)).toBeNull();
    fireEvent.submit(submit.form!);
    expect(summary.mutate).not.toHaveBeenCalled();
    gate.resolve();
    expect(await screen.findByText(/21 invocations/)).toBeTruthy();
    expect(submit.disabled).toBe(false);
  });

  it('keeps the confirmed restart and its error visible if a count refetch fails', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const state = killState();
    state.type = 'restart-as-new';
    const page = Promise.withResolvers<void>();
    summary.mutate.mockReturnValue(page.promise);
    renderDialog(state, client);
    expect(await screen.findByText(/70K invocations/)).toBeTruthy();
    const gate = Promise.withResolvers<void>();
    summary.gate = gate.promise;
    const refresh = client.invalidateQueries();
    await waitFor(() => expect(summary.calls).toBe(2));
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Restart' }));
    await waitFor(() => expect(summary.mutate).toHaveBeenCalledOnce());
    await act(async () => {
      gate.reject(new Error('Count unavailable'));
      await refresh;
    });
    await waitFor(() =>
      expect(client.getQueryCache().getAll()[0]?.state.status).toBe('error'),
    );
    expect(screen.queryByText(/Close this dialog and try again/)).toBeNull();
    expect(screen.getByText(/70K invocations/)).toBeTruthy();
    page.reject(new Error('Restart response lost'));
    expect(await screen.findByText(/outcome is unknown/)).toBeTruthy();
    expect(screen.queryByText(/Close this dialog and try again/)).toBeNull();
    expect(screen.queryByText(/Count unavailable/)).toBeNull();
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
