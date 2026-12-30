import type {
  Invocation,
  InvocationFuture,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type PropsWithChildren, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { Status } from '../../Status';
import { Entry } from '../Entry';
import { JournalContextProvider } from '../JournalContext';
import { COMPACT_DETAIL } from '../useJournalDetail';
import { AwaitingOn, AwaitingOnEntries } from './AwaitingOn';
import { CompleteFormHost } from './CompleteFormHost';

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

const [pendingAwakeable] = invocation.journal?.entries ?? [];

function renderWithUpdates(
  initialValue: unknown,
  children: (value: unknown) => ReactNode,
) {
  let setValue: (value: unknown) => void = () => undefined;
  function Content() {
    const [value, set] = useState(initialValue);
    setValue = set;
    return children(value);
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider
        router={createMemoryRouter([{ path: '/', element: <Content /> }])}
      />
    </QueryClientProvider>,
  );
  return (value: unknown) => act(() => setValue(value));
}

const renderEntries = (initialFuture: unknown) =>
  renderWithUpdates(initialFuture, (future) => (
    <CompleteFormHost>
      <AwaitingOnEntries
        future={future as InvocationFuture}
        invocation={invocation}
        isPending
      />
    </CompleteFormHost>
  ));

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
  it('keeps its target and text when its awakeable leaves the list', () => {
    const update = renderEntries(
      all(awakeable(17), awakeable(18), awakeable(19)),
    );
    openForm(1, 'for 18');

    update(all(awakeable(17), awakeable(19)));
    submitForm();

    expect(sent).toHaveBeenCalledExactlyOnceWith({
      awakeableId: 'awakeable_18',
      action: 'reject',
      message: 'for 18',
    });
  });

  it('starts empty after another form was closed', () => {
    renderEntries(all(awakeable(17), awakeable(18)));
    openForm(0, 'for 17');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    openForm(1, '');
    submitForm();

    expect(screen.queryByDisplayValue('for 17')).toBeNull();
    expect(
      within(screen.getByRole('dialog')).getByText('awakeable_18'),
    ).toBeTruthy();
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

  it('keeps its signal and text when another signal arrives', () => {
    const update = renderEntries(
      all(signal('other'), signal('approve'), sleep(1)),
    );
    openForm(1, 'for approve');

    update(all(signal('approve'), sleep(2)));
    submitForm();

    expect(sent).toHaveBeenCalledExactlyOnceWith({
      signalName: 'approve',
      action: 'reject',
      message: 'for approve',
    });
  });

  it('stays open when its row leaves the visible part of a long list', () => {
    renderEntries(
      all(...Array.from({ length: 50 }, (_, index) => awakeable(17 + index))),
    );
    openForm(2, 'for 19');

    act(() => hideRows());

    expect(screen.getAllByText(/^awakeable_/)).toHaveLength(1);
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
    const update = renderWithUpdates(initialInvocation, (value) => (
      <Status invocation={value as Invocation} timeline={false} />
    ));
    fireEvent.click(screen.getByRole('button', { name: /awaiting 1 entry/ }));
    return update;
  }

  it('keeps its text when the invocation suspends', () => {
    const update = renderStatus(waiting('inv_1', 'running'));
    openForm(0, 'mine');

    update(waiting('inv_1', 'suspended'));

    expect(screen.getByDisplayValue('mine')).toBeTruthy();
  });

  it.each([
    ['runs a step between two waits', { status: 'running' }],
    ['resumes', { status: 'ready' }],
    ['completes', { status: 'succeeded' }],
  ])('keeps its text when the invocation %s', (_name, between) => {
    const update = renderStatus(waiting('inv_1', 'suspended'));
    openForm(0, 'mine');

    update({ id: 'inv_1', ...between });

    expect(screen.queryByRole('button', { name: /awaiting/ })).toBeNull();
    expect(screen.getByDisplayValue('mine')).toBeTruthy();
  });

  it('closes when the page shows another invocation', () => {
    const update = renderStatus(waiting('inv_1', 'suspended'));
    openForm(0, 'mine');

    update(waiting('inv_2', 'suspended'));

    expect(screen.queryByDisplayValue('mine')).toBeNull();
  });
});

it('closes a form opened from the Lifecycle when the page shows another invocation', () => {
  const update = renderWithUpdates('inv_1', (id) => (
    <AwaitingOn
      future={all(awakeable(17)) as InvocationFuture}
      invocationId={String(id)}
      invocation={{ ...invocation, id: String(id) }}
      isPending
    />
  ));
  fireEvent.click(screen.getByRole('button', { name: /awaiting 1 entry/ }));
  openForm(0, 'mine');

  update('inv_2');

  expect(screen.queryByDisplayValue('mine')).toBeNull();
});

it('keeps a form opened from a journal row when the row goes away', () => {
  const update = renderWithUpdates(true, (hasRow) => (
    <JournalContextProvider
      invocationIds={['inv_1']}
      start={0}
      end={1}
      dataUpdatedAt={1}
      isLive
      detail={COMPACT_DETAIL}
    >
      {Boolean(hasRow) && (
        <Entry entry={pendingAwakeable} invocation={invocation} depth={0} />
      )}
    </JournalContextProvider>
  ));
  openForm(0, 'mine');

  update(false);

  expect(screen.queryByRole('button', { name: 'Complete…' })).toBeNull();
  expect(screen.getByDisplayValue('mine')).toBeTruthy();
});
