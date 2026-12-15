import { render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { Entry } from './Entry';
import { JournalInvocationProvider } from './entries/EntryCodecProvider';

const pausedError = vi.hoisted(() =>
  vi.fn(() => ({ data: { relatedCommandIndex: 0 } })),
);

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useGetPausedError: pausedError,
}));

vi.mock('@restate/features-codec', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/features-codec')>()),
  useResolvedCodecOptions: vi.fn(),
}));

vi.mock('./entries/Run', () => ({
  Run: () => <button>Payload</button>,
}));

vi.mock('./entries/EntryCodecProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./entries/EntryCodecProvider')>()),
  EntryCodecProvider: ({ children }: React.PropsWithChildren) => children,
}));

beforeEach(() => {
  pausedError.mockClear();
});
type Props = ComponentProps<typeof Entry>;
const entry = {
  category: 'command',
  type: 'Run',
  index: 1,
  commandIndex: 0,
} as Props['entry'];

it('uses the journal failure index without subscribing each row or remounting its content', () => {
  const view = (status: 'running' | 'paused', failureCommandIndex?: number) => {
    const invocation = { id: 'inv_test', status } as Props['invocation'];
    return (
      <JournalInvocationProvider
        invocation={invocation}
        failureCommandIndex={failureCommandIndex}
      >
        <Entry entry={entry} invocation={invocation} depth={0} />
      </JournalInvocationProvider>
    );
  };
  const { getByRole, rerender } = render(view('running'));
  const trigger = getByRole('button');
  const failure = () =>
    trigger.closest('[data-last-failure]')?.getAttribute('data-last-failure');
  expect(failure()).toBe('false');
  rerender(view('paused', 0));
  expect(failure()).toBe('true');
  rerender(view('running'));
  expect(failure()).toBe('false');
  expect(getByRole('button')).toBe(trigger);
  expect(pausedError).not.toHaveBeenCalled();
});

it('highlights the related command in a paused preview without a timeline provider', () => {
  const last = { ...entry, index: 2, commandIndex: 1 } as Props['entry'];
  const invocation = {
    id: 'inv_preview',
    status: 'paused',
    journal: { entries: [entry, last] },
  } as Props['invocation'];
  const { getAllByRole } = render(
    <>
      <Entry entry={entry} invocation={invocation} depth={0} />
      <Entry entry={last} invocation={invocation} depth={0} />
    </>,
  );
  expect(pausedError).toHaveBeenCalledWith('inv_preview', { enabled: true });
  expect(
    getAllByRole('button').map((button) =>
      button.closest('[data-last-failure]')?.getAttribute('data-last-failure'),
    ),
  ).toEqual(['true', 'false']);
});

it('reads the paused command of a child separately', () => {
  const root = { id: 'inv_test', status: 'running' } as Props['invocation'];
  const child = { id: 'inv_child', status: 'paused' } as Props['invocation'];
  const { getByRole } = render(
    <JournalInvocationProvider invocation={root} failureCommandIndex={1}>
      <Entry entry={entry} invocation={child} depth={1} />
    </JournalInvocationProvider>,
  );
  const row = getByRole('button').closest('[data-last-failure]');
  expect(row?.getAttribute('data-last-failure')).toBe('false');
  expect(row?.classList.contains('bg-warning-subtle')).toBe(true);
  expect(pausedError).toHaveBeenCalledWith('inv_child', { enabled: true });
});
