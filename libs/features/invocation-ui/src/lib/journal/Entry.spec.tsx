import { render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { Entry } from './Entry';
import { Input } from './entries/Input';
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

vi.mock('./entries/Output', () => ({
  Output: () => <button>Result</button>,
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

it('keeps command links and updates their status as a retry recovers', () => {
  const invocation = {
    id: 'inv_test',
    status: 'running',
  } as Props['invocation'];
  const row = (problemTone?: Props['problemTone']) => (
    <Entry
      entry={entry}
      invocation={invocation}
      depth={0}
      lineHref="#command-0"
      isLineSelected
      problemTone={problemTone}
    />
  );
  const { getByRole, rerender } = render(row('warning'));
  const line = getByRole('link', {
    name: '0',
    description: 'Paused or retrying',
  });
  expect(line.getAttribute('href')).toBe('#command-0');
  expect(line.getAttribute('aria-current')).toBe('location');
  rerender(row('neutral'));
  expect(
    getByRole('link', { name: '0', description: 'Recovered after an error' }),
  ).toBe(line);
  rerender(row('unrecovered'));
  expect(
    getByRole('link', {
      name: '0',
      description: "Didn't recover from an error",
    }),
  ).toBe(line);
  rerender(row());
  expect(getByRole('link', { name: '0', description: '' })).toBe(line);
});

it('labels a problem on an unnumbered input without hiding the handler', () => {
  const { getByRole, getByText } = render(
    <Input
      invocation={
        {
          id: 'inv_test',
          target_handler_name: 'capture',
        } as Props['invocation']
      }
      problemTone="warning"
    />,
  );
  expect(getByRole('img', { name: 'Paused or retrying' })).toBeTruthy();
  expect(getByText('capture')).toBeTruthy();
});

it('numbers the result of a handler but not the result of an actor', () => {
  const output = {
    category: 'command',
    type: 'Output',
    index: 1,
    commandIndex: 1,
  } as Props['entry'];
  const attempt = {
    category: 'event',
    type: 'Attempt',
    index: 2,
    attemptKey: 'attempt-1',
  } as Props['entry'];
  const view = (entries: Props['entry'][]) => (
    <Entry
      entry={output}
      invocation={
        {
          id: 'inv_test',
          status: 'succeeded',
          journal: { entries },
        } as Props['invocation']
      }
      depth={0}
    />
  );
  const { queryByText, rerender } = render(view([output]));
  expect(queryByText('1')).toBeTruthy();
  rerender(view([output, attempt]));
  expect(queryByText('1')).toBeNull();
});
