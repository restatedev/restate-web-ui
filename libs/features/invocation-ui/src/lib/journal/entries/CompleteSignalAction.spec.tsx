import type {
  Invocation,
  InvocationFuture,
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

const server = { journalSize: 1, completedAt: undefined as string | undefined };

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useWarmInvocationStatusDetails: vi.fn(),
  useGetCachedInvocationJournalWithInvocationV2: (id: string) => ({
    data: { id, journal_size: server.journalSize, journal: { entries: [] } },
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

const rowInvocation = {
  id: 'inv_1',
  status: 'suspended',
  journal_size: 1,
  suspended_waiting_future_json: {
    Single: { SignalName: 'approve' },
  } as InvocationFuture,
} as Invocation;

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

function openRowForm() {
  renderPage(row);
  fireEvent.click(screen.getByRole('button', { name: /awaiting 1 entry/ }));
  openForm();
}

function openForm() {
  fireEvent.click(screen.getByRole('button', { name: 'Complete…' }));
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

describe('a signal form', () => {
  beforeEach(() => {
    sent.mockClear();
    Object.assign(server, { journalSize: 1, completedAt: undefined });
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
          invocationId="inv_1"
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
});
