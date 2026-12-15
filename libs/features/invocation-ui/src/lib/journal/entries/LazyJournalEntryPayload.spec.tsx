import type { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { LazyJournalEntryPayload } from './LazyJournalEntryPayload';

function actorCall(index: number, result: Partial<JournalEntryV2>) {
  return {
    index,
    category: 'command',
    type: 'Call',
    attemptKey: 'attempt-1',
    isLoaded: true,
    isPending: false,
    ...result,
  } as JournalEntryV2;
}

describe('LazyJournalEntryPayload.Value', () => {
  it('shows each actor call its own result', () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <LazyJournalEntryPayload.Value
          invocationId="inv_actor"
          entry={actorCall(1, {
            resultType: 'failure',
            error: { message: 'Cancelled', restateCode: '409' },
          } as Partial<JournalEntryV2>)}
        />
        <LazyJournalEntryPayload.Value
          invocationId="inv_actor"
          entry={actorCall(2, {
            resultType: 'success',
          } as Partial<JournalEntryV2>)}
        />
        <LazyJournalEntryPayload.Value
          invocationId="inv_actor"
          entry={actorCall(3, {
            resultType: 'failure',
            error: { message: 'Not found', restateCode: '404' },
          } as Partial<JournalEntryV2>)}
        />
      </QueryClientProvider>,
    );

    expect(screen.getAllByText('Cancelled')).toHaveLength(1);
    expect(screen.getAllByText('Not found')).toHaveLength(1);
  });
});
