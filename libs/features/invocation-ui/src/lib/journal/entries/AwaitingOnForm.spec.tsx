import type {
  Invocation,
  InvocationFuture,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type PropsWithChildren } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { Status } from '../../Status';
import { AwaitingOnEntries } from './AwaitingOn';

const sent = vi.hoisted(() => vi.fn());

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useWarmInvocationStatusDetails: vi.fn(),
  useGetPausedError: () => ({}),
  useGetCachedInvocationJournalWithInvocationV2: (id: string) => ({
    data: { id, status: 'suspended', journal: { entries: [] } },
  }),
  useCompleteAwakeable: () => ({ mutate: sent, reset: vi.fn() }),
  useSendInvocationSignal: () => ({ mutate: sent, reset: vi.fn() }),
}));

vi.mock('@restate/features-restate-context', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/features-restate-context')
  >()),
  useRestateContext: () => ({ isVersionGte: () => true }),
}));

vi.mock('@restate/features-codec', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/features-codec')>()),
  useCodecRuntime: () => ({}),
}));

vi.mock('./EntryCodecProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./EntryCodecProvider')>()),
  EntryCodecProvider: ({ children }: PropsWithChildren) => children,
}));

vi.mock('./EntryExpression', () => ({
  EntryExpression: ({ entry }: { entry: { id?: string } }) => (
    <span>{entry.id}</span>
  ),
}));

const cancel = { Single: { SignalIndex: 1 } };
const awakeable = (signalIndex: number) => ({
  Single: { SignalIndex: signalIndex },
});
const signal = (signalName: string) => ({ Single: { SignalName: signalName } });
const sleep = (completionId: number) => ({
  Single: { CompletionId: completionId },
});
const all = (...children: unknown[]) => ({
  FirstCompleted: [cancel, { AllSucceededOrFirstFailed: children }],
});
const race = (...children: unknown[]) => ({ FirstCompleted: children });

const invocation = {
  id: 'inv_1',
  status: 'suspended',
  journal: {
    entries: [17, 18, 19, 20].map(
      (signalIndex) =>
        ({
          category: 'notification',
          type: 'CompleteAwakeable',
          id: `awakeable_${signalIndex}`,
          signalIndex,
          isPending: true,
        }) as JournalEntryV2,
    ),
  },
} as NonNullable<Parameters<typeof AwaitingOnEntries>[0]['invocation']>;

function renderEntries(initialFuture: unknown) {
  let setFuture: (future: unknown) => void = () => undefined;
  function Entries() {
    const [future, set] = useState(initialFuture);
    setFuture = set;
    return (
      <AwaitingOnEntries
        future={future as InvocationFuture}
        invocation={invocation}
        isPending
      />
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider
        router={createMemoryRouter([{ path: '/', element: <Entries /> }])}
      />
    </QueryClientProvider>,
  );
  return (future: unknown) => act(() => setFuture(future));
}

function openForm(row: number, message: string) {
  const button = screen.getAllByRole('button', { name: 'Complete…' })[row];
  fireEvent.click(button as HTMLElement);
  fireEvent.click(screen.getByRole('radio', { name: /Reject/ }));
  fireEvent.change(screen.getByPlaceholderText('Failure message'), {
    target: { value: message },
  });
}

function submitForm() {
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Reject' }));
}

let hideRows: VoidFunction = () => undefined;

class FakeIntersectionObserver {
  targets = new Set<Element>();
  constructor(callback: IntersectionObserverCallback) {
    hideRows = () =>
      callback(
        [...this.targets].map(
          (target) =>
            ({ target, isIntersecting: false }) as IntersectionObserverEntry,
        ),
        this as unknown as IntersectionObserver,
      );
  }
  observe(target: Element) {
    this.targets.add(target);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
}

beforeAll(() => {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  sent.mockClear();
});

describe('a form opened from the awaited entries', () => {
  it('closes when its awakeable completes elsewhere', () => {
    const update = renderEntries(
      all(awakeable(17), awakeable(18), awakeable(19)),
    );
    openForm(1, 'for 18');

    update(all(awakeable(17), awakeable(19)));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps its target and text when an earlier awakeable completes', () => {
    const update = renderEntries(
      all(awakeable(17), awakeable(18), awakeable(19)),
    );
    openForm(2, 'for 19');

    update(all(awakeable(19), awakeable(18)));
    submitForm();

    expect(sent).toHaveBeenCalledExactlyOnceWith({
      awakeableId: 'awakeable_19',
      action: 'reject',
      message: 'for 19',
    });
  });

  it('keeps its target and text when another group completes', () => {
    const update = renderEntries(
      all(
        race(awakeable(17), sleep(1)),
        race(awakeable(18), sleep(2)),
        race(awakeable(19), sleep(3)),
      ),
    );
    openForm(2, 'for 19');

    update(all(race(awakeable(19), sleep(3)), race(awakeable(18), sleep(2))));
    submitForm();

    expect(sent).toHaveBeenCalledExactlyOnceWith({
      awakeableId: 'awakeable_19',
      action: 'reject',
      message: 'for 19',
    });
  });

  it('closes when its whole group completes', () => {
    const update = renderEntries(
      all(race(awakeable(17), sleep(1)), race(awakeable(18), sleep(2))),
    );
    openForm(0, 'for 17');

    update(all(race(awakeable(18), sleep(2))));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes for the first of two signals with the same name', () => {
    const update = renderEntries(all(signal('approve'), signal('approve')));
    openForm(0, 'for the first');

    update(all(signal('approve')));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays open for the second of two signals with the same name', () => {
    const update = renderEntries(all(signal('approve'), signal('approve')));
    openForm(1, 'for the second');

    update(all(signal('approve')));
    submitForm();

    expect(sent).toHaveBeenCalledExactlyOnceWith({
      signalName: 'approve',
      action: 'reject',
      message: 'for the second',
    });
  });

  it('stays open when its row leaves the visible part of a long list', () => {
    renderEntries(
      all(...Array.from({ length: 50 }, (_, index) => awakeable(17 + index))),
    );
    openForm(2, 'for 19');

    act(() => hideRows());

    expect(screen.getAllByText(/^awakeable_/)).toHaveLength(2);
    submitForm();
    expect(sent).toHaveBeenCalledExactlyOnceWith({
      awakeableId: 'awakeable_19',
      action: 'reject',
      message: 'for 19',
    });
  });
});

describe('a form opened from the status', () => {
  const waiting = (id: string, status: 'running' | 'suspended') => ({
    id,
    status,
    [status === 'running'
      ? 'last_awaiting_on_future_json'
      : 'suspended_waiting_future_json']: signal('approve'),
  });

  function renderStatus(initialInvocation: unknown) {
    let setInvocation: (invocation: unknown) => void = () => undefined;
    function InvocationStatus() {
      const [value, set] = useState(initialInvocation);
      setInvocation = set;
      return <Status invocation={value as Invocation} timeline={false} />;
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider
          router={createMemoryRouter([
            { path: '/', element: <InvocationStatus /> },
          ])}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /awaiting 1 entry/ }));
    return (value: unknown) => act(() => setInvocation(value));
  }

  it('keeps its text when the invocation suspends', () => {
    const update = renderStatus(waiting('inv_1', 'running'));
    openForm(0, 'mine');

    update(waiting('inv_1', 'suspended'));

    expect(screen.getByDisplayValue('mine')).toBeTruthy();
  });

  it('closes when the page shows another invocation', () => {
    const update = renderStatus(waiting('inv_1', 'suspended'));
    openForm(0, 'mine');

    update(waiting('inv_2', 'suspended'));

    expect(screen.queryByDisplayValue('mine')).toBeNull();
  });
});
