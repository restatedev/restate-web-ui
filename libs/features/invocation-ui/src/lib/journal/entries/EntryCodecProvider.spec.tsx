import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { useGetInvocationStatusDetails } from '@restate/data-access-admin-api-hooks';
import { render } from '@testing-library/react';
import type { ComponentProps, PropsWithChildren } from 'react';
import { JournalEntriesContext } from '../JournalContext';
import { COMPACT_DETAIL } from '../useJournalDetail';
import {
  useCodec,
  useResolvedCodecOptions,
  type RestateCodecOptions,
} from '@restate/features-codec';
import {
  EntryCodecProvider,
  JournalInvocationProvider,
} from './EntryCodecProvider';

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  useGetInvocationStatusDetails: vi.fn(() => ({
    data: undefined,
    isPending: false,
    error: null,
  })),
}));

vi.mock('@restate/features-codec', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@restate/features-codec')>()),
  CodecOptionsProvider: ({ children }: PropsWithChildren) => children,
  useResolvedCodecOptions: vi.fn((options: RestateCodecOptions) => ({
    ...options,
    deploymentId: { value: 'resolved' },
  })),
}));

const call = {
  category: 'command',
  type: 'Call',
  invocationId: 'inv_grandchild',
} as JournalEntryV2;

const expandedChild = { id: 'inv_child' } as ComponentProps<
  typeof EntryCodecProvider
>['invocation'];

describe('EntryCodecProvider', () => {
  beforeEach(() => {
    vi.mocked(useGetInvocationStatusDetails).mockClear();
  });

  it('shares resolved metadata and keeps each command name', () => {
    function ReadOptions() {
      const options = useCodec();
      return (
        <span>
          {options.deploymentId?.value}/{options.command?.name}
        </span>
      );
    }
    const root = {
      id: 'inv_root',
      target_service_name: 'orders',
    } as typeof expandedChild;
    const { getByText } = render(
      <JournalInvocationProvider invocation={root}>
        {['read', 'save'].map((name) => (
          <EntryCodecProvider
            key={name}
            entry={{ type: 'Run', category: 'command', name } as JournalEntryV2}
            invocation={root}
          >
            <ReadOptions />
          </EntryCodecProvider>
        ))}
      </JournalInvocationProvider>,
    );
    expect(getByText('resolved/read')).toBeTruthy();
    expect(getByText('resolved/save')).toBeTruthy();
    expect(useResolvedCodecOptions).toHaveBeenCalledTimes(1);
    expect(useGetInvocationStatusDetails).not.toHaveBeenCalled();
  });

  it('skips the status subscription for a local command', () => {
    const entry = { category: 'command', type: 'Run' } as JournalEntryV2;
    render(<EntryCodecProvider entry={entry} invocation={expandedChild} />);

    expect(useGetInvocationStatusDetails).not.toHaveBeenCalled();
  });

  it('keeps content mounted when a pending call receives its id', () => {
    const pending = { category: 'command', type: 'Call' } as JournalEntryV2;
    const view = (entry: JournalEntryV2) => (
      <EntryCodecProvider entry={entry} invocation={expandedChild}>
        <button>Payload</button>
      </EntryCodecProvider>
    );
    const { getByRole, rerender } = render(view(pending));
    const trigger = getByRole('button');
    rerender(view(call));

    expect(getByRole('button')).toBe(trigger);
    expect(useGetInvocationStatusDetails).toHaveBeenLastCalledWith(
      'inv_grandchild',
      'inv_child',
    );
  });

  it('reads a nested call from the statuses of the journal that shows it', () => {
    render(
      <JournalEntriesContext.Provider
        value={{ detail: COMPACT_DETAIL, referenceInvocationId: 'inv_root' }}
      >
        <EntryCodecProvider entry={call} invocation={expandedChild} />
      </JournalEntriesContext.Provider>,
    );

    expect(useGetInvocationStatusDetails).toHaveBeenCalledWith(
      'inv_grandchild',
      'inv_root',
    );
  });

  it('falls back to the invocation of the entry outside a journal', () => {
    render(<EntryCodecProvider entry={call} invocation={expandedChild} />);

    expect(useGetInvocationStatusDetails).toHaveBeenCalledWith(
      'inv_grandchild',
      'inv_child',
    );
  });
});
