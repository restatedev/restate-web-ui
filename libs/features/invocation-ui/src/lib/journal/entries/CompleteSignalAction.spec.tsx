import type {
  Invocation,
  InvocationFuture,
  JournalEntryV2,
} from '@restate/data-access-admin-api-spec';
import { AdminBaseURLProvider } from '@restate/data-access-admin-api';
import { setQueryClient } from '@restate/util-react-query';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState, type PropsWithChildren, type ReactElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { Status } from '../../Status';
import { CompleteSignalAction } from './CompleteSignalAction';

const server = {
  journalSize: 1,
  cachedJournalSize: undefined as number | undefined,
  completedAt: undefined as string | undefined,
  entries: [] as JournalEntryV2[],
  awaited: {} as Partial<Invocation>,
};

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useWarmInvocationStatusDetails: vi.fn(),
  useGetCachedInvocationJournalWithInvocationV2: (id: string) => ({
    data: {
      id,
      journal_size: server.cachedJournalSize ?? server.journalSize,
      ...server.awaited,
      journal: { entries: server.entries },
    },
  }),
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

vi.mock('./EntryExpression', () => ({ EntryExpression: () => null }));

const sent = vi.fn<(body: unknown) => void>();

async function answer(request: Request) {
  const { pathname } = new URL(request.url);
  if (pathname === '/invocations/inv_1/signals/approve') {
    sent(await request.json());
    return new Response(null, {
      status: 202,
      headers: { 'Content-Length': '0' },
    });
  }
  const { query } = pathname === '/query' ? await request.json() : {};
  return Response.json({
    rows: String(query).includes('FROM sys_invocation WHERE')
      ? [
          {
            id: 'inv_1',
            status: server.completedAt ? 'completed' : 'suspended',
            journal_size: server.journalSize,
            completed_at: server.completedAt,
          },
        ]
      : [],
  });
}

const approve = { Single: { SignalName: 'approve' } } as InvocationFuture;
const suspended = {
  status: 'suspended',
  suspended_waiting_future_json: approve,
} as Partial<Invocation>;
const running = {
  status: 'running',
  last_awaiting_on_future_json: approve,
} as Partial<Invocation>;

const awaitingFirst = (...others: object[]) =>
  ({
    status: 'running',
    last_awaiting_on_future_json: {
      FirstCompleted: [
        { Single: { SignalIndex: 1 } },
        {
          FirstCompleted: [
            approve,
            ...others.map((other) => ({ Single: other })),
          ],
        },
      ],
    },
  }) as Partial<Invocation>;

const rowInvocation = {
  id: 'inv_1',
  journal_size: 1,
  ...suspended,
} as Invocation;

const command = (type: string) =>
  ({ category: 'command', type }) as JournalEntryV2;
const notification = (type: string, id = {}) =>
  ({ category: 'notification', type, ...id }) as JournalEntryV2;
const signal = (signalName: string, isPending = false) =>
  ({ ...notification('Signal'), signalName, isPending }) as JournalEntryV2;

const row = <Status invocation={rowInvocation} timeline={false} />;

function renderPage(element: ReactElement) {
  const client = new QueryClient();
  setQueryClient(client);
  render(
    <AdminBaseURLProvider baseUrl="http://localhost:9070">
      <QueryClientProvider client={client}>
        <RouterProvider router={createMemoryRouter([{ path: '/', element }])} />
      </QueryClientProvider>
    </AdminBaseURLProvider>,
  );
}

function openAwaitedForm(
  awaited: Partial<Invocation>,
  entries: JournalEntryV2[],
) {
  Object.assign(server, { journalSize: entries.length, entries, awaited });
  openRowForm(
    <Status
      invocation={
        {
          id: 'inv_1',
          journal_size: entries.length,
          ...awaited,
        } as Invocation
      }
      timeline={false}
    />,
  );
}

function openRowForm(element = row) {
  renderPage(element);
  fireEvent.click(screen.getByRole('button', { name: /awaiting \d entr/ }));
  openForm();
}

function openForm() {
  const [first] = screen.getAllByRole('button', { name: 'Complete…' });
  fireEvent.click(first as HTMLElement);
  fireEvent.click(screen.getByRole('radio', { name: /Reject/ }));
  type('mine');
}

function type(message: string) {
  fireEvent.change(screen.getByPlaceholderText('Failure message'), {
    target: { value: message },
  });
}

function submit(name: string) {
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name }));
}

function pressEnter() {
  const form = screen.getByPlaceholderText('Failure message').closest('form');
  fireEvent.submit(form as HTMLFormElement);
}

describe('a signal form', () => {
  beforeEach(() => {
    sent.mockClear();
    Object.assign(server, {
      journalSize: 1,
      cachedJournalSize: undefined,
      completedAt: undefined,
      entries: [],
      awaited: {},
    });
    vi.stubGlobal('fetch', vi.fn(answer));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sends when the invocation still waits as the row showed it', async () => {
    openRowForm();
    submit('Reject');

    await waitFor(() =>
      expect(sent).toHaveBeenCalledExactlyOnceWith({ message: 'mine' }),
    );
    await waitFor(() =>
      expect(screen.queryByPlaceholderText('Failure message')).toBeNull(),
    );
  });

  it.each([
    ['moved on before the form opened', () => (server.journalSize = 2), false],
    ['moved on while the form was open', () => (server.journalSize = 2), true],
    [
      'was killed while the form was open',
      () => (server.completedAt = '2026-12-30T10:00:00Z'),
      true,
    ],
  ])(
    'keeps the text and asks first when the invocation %s',
    async (_name, moveOn, isFormOpen) => {
      if (!isFormOpen) moveOn();
      openRowForm();
      if (isFormOpen) moveOn();
      submit('Reject');

      expect(await screen.findByText(/has moved on/)).toBeTruthy();
      expect(screen.getByDisplayValue('mine')).toBeTruthy();
      expect(sent).not.toHaveBeenCalled();
    },
  );

  it('sends anyway while the invocation keeps moving on', async () => {
    openRowForm();
    server.journalSize = 2;
    submit('Reject');
    await screen.findByText(/has moved on/);

    server.journalSize = 3;
    type('still mine');
    submit('Reject anyway');

    await waitFor(() =>
      expect(sent).toHaveBeenCalledExactlyOnceWith({ message: 'still mine' }),
    );
  });

  it('leaves the page as it is while it asks', async () => {
    openRowForm();
    server.journalSize = 2;
    const refreshed = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    submit('Reject');
    await screen.findByText(/has moved on/);
    await act(async () => undefined);

    expect(refreshed).not.toHaveBeenCalled();
    refreshed.mockRestore();
  });

  it('asks first when a live page shows the next wait while the form is open', async () => {
    let showNextWait: VoidFunction = () => undefined;
    function LiveRow() {
      const [journalSize, setJournalSize] = useState(1);
      showNextWait = () => setJournalSize(2);
      return (
        <CompleteSignalAction
          signalName="approve"
          invocation={rowInvocation}
          journalSize={journalSize}
        />
      );
    }
    renderPage(<LiveRow />);
    openForm();
    server.journalSize = 2;
    act(() => showNextWait());
    submit('Reject');

    expect(await screen.findByText(/has moved on/)).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
  });

  it.each([
    ['the signal', running, signal('approve')],
    [
      'another signal',
      awaitingFirst({ SignalName: 'reject' }),
      signal('reject'),
    ],
  ])(
    'asks first when %s arrives on a live page while the form is open',
    async (_name, awaited, arrival) => {
      let refresh: VoidFunction = () => undefined;
      function LivePage() {
        const [journalSize, setJournalSize] = useState(1);
        refresh = () => setJournalSize(server.journalSize);
        return (
          <Status
            invocation={
              {
                id: 'inv_1',
                journal_size: journalSize,
                ...awaited,
              } as Invocation
            }
            timeline={false}
          />
        );
      }
      Object.assign(server, { entries: [command('Input')], awaited });
      openRowForm(<LivePage />);
      Object.assign(server, {
        journalSize: 2,
        entries: [command('Input'), arrival],
      });
      act(() => refresh());
      pressEnter();

      expect(await screen.findByText(/has moved on/)).toBeTruthy();
      expect(screen.getByDisplayValue('mine')).toBeTruthy();
      expect(sent).not.toHaveBeenCalled();

      submit('Reject anyway');
      await waitFor(() =>
        expect(sent).toHaveBeenCalledExactlyOnceWith({ message: 'mine' }),
      );
    },
  );

  it('warns that the signal has already arrived while the server still lists it', async () => {
    openAwaitedForm(running, [command('Input'), signal('approve')]);

    expect(screen.getByText(/has already arrived/)).toBeTruthy();
    submit('Reject anyway');

    await waitFor(() =>
      expect(sent).toHaveBeenCalledExactlyOnceWith({ message: 'mine' }),
    );
  });

  it('asks only once when an old row opens the form with a warning', async () => {
    Object.assign(server, {
      journalSize: 2,
      entries: [command('Input'), signal('approve')],
      awaited: running,
    });
    openRowForm(
      <Status
        invocation={{ ...rowInvocation, ...running } as Invocation}
        timeline={false}
      />,
    );
    submit('Reject anyway');

    await waitFor(() =>
      expect(sent).toHaveBeenCalledExactlyOnceWith({ message: 'mine' }),
    );
  });

  it('asks first when a refreshed row opens the form from an older cached journal', async () => {
    Object.assign(server, {
      journalSize: 2,
      cachedJournalSize: 1,
      entries: [command('Input')],
      awaited: running,
    });
    openRowForm(
      <Status
        invocation={
          { ...rowInvocation, ...running, journal_size: 2 } as Invocation
        }
        timeline={false}
      />,
    );
    submit('Reject');

    expect(await screen.findByText(/has moved on/)).toBeTruthy();
    expect(screen.getByDisplayValue('mine')).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
  });

  it('asks again when the invocation moves on after the form opened with a warning', async () => {
    openAwaitedForm(running, [command('Input'), signal('approve')]);
    server.journalSize = 3;
    submit('Reject anyway');

    expect(await screen.findByText(/has moved on/)).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
  });

  it.each([
    [
      'another signal',
      awaitingFirst({ SignalName: 'reject' }),
      [command('Input'), signal('reject')],
    ],
    [
      'a timer',
      awaitingFirst({ CompletionId: 1 }),
      [
        command('Input'),
        command('Sleep'),
        notification('Sleep', { completionId: 1 }),
      ],
    ],
    [
      'an awakeable',
      awaitingFirst({ SignalIndex: 17 }),
      [
        command('Input'),
        notification('CompleteAwakeable', { signalIndex: 17 }),
      ],
    ],
    [
      'a cancellation',
      awaitingFirst(),
      [command('Input'), notification('Cancel')],
    ],
  ])(
    'warns that the wait may be over after %s',
    async (_name, awaited, entries) => {
      openAwaitedForm(awaited, entries);

      expect(screen.getByText(/may already be over/)).toBeTruthy();
      submit('Reject anyway');

      await waitFor(() =>
        expect(sent).toHaveBeenCalledExactlyOnceWith({ message: 'mine' }),
      );
    },
  );

  it.each([
    ['a first wait', running, [command('Input')]],
    [
      'a race with a timer that has not fired',
      awaitingFirst({ CompletionId: 1 }),
      [command('Input'), command('Sleep')],
    ],
    [
      'the next race after a stored ctx.run',
      awaitingFirst({ SignalName: 'reject' }),
      [command('Input'), signal('reject'), command('Run'), notification('Run')],
    ],
    [
      'a first wait listed in the journal',
      running,
      [command('Input'), signal('approve', true)],
    ],
    [
      'a first wait after another signal',
      running,
      [command('Input'), signal('reject')],
    ],
    [
      'a suspended second wait',
      suspended,
      [command('Input'), signal('approve')],
    ],
    [
      'a second wait after a stored ctx.run',
      running,
      [
        command('Input'),
        signal('approve'),
        command('Run'),
        notification('Run'),
      ],
    ],
    [
      'a second wait after a stored one-way call',
      running,
      [command('Input'), signal('approve'), command('OneWayCall')],
    ],
    [
      'a second wait after an earlier ctx.run has finished',
      running,
      [
        command('Input'),
        command('Run'),
        signal('approve'),
        notification('Run'),
      ],
    ],
  ])('sends without a warning on %s', async (_name, awaited, entries) => {
    openAwaitedForm(awaited, entries);

    expect(screen.queryByText(/may complete a later wait/)).toBeNull();
    submit('Reject');

    await waitFor(() =>
      expect(sent).toHaveBeenCalledExactlyOnceWith({ message: 'mine' }),
    );
  });
});
