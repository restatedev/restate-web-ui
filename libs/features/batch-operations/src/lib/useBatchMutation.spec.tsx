import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { BatchInvocationsRequestBody } from '@restate/data-access-admin-api-spec';
import {
  showInfoNotification,
  showSuccessNotification,
} from '@restate/ui-notification';
import { useBatchMutation } from './useBatchMutation';

const mutationFn = vi.hoisted(() => vi.fn());

vi.mock('@restate/data-access-admin-api', () => ({
  useAdminBaseUrl: () => '',
  adminApi: () => ({ mutationFn }),
}));

vi.mock('@restate/ui-notification', () => ({
  showInfoNotification: vi.fn(),
  showSuccessNotification: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function retry(successful: number, failed = 0, selected = true) {
  const onOpenChange = vi.fn();
  const client = new QueryClient();
  const { result } = renderHook(
    () => useBatchMutation('retry-now', 1000, vi.fn(), onOpenChange, vi.fn()),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  mutationFn.mockResolvedValueOnce({ successful, failed, hasMore: false });
  const body: BatchInvocationsRequestBody = {
    filters: [
      {
        field: 'id',
        type: 'STRING_LIST',
        operation: 'IN',
        value: ['inv_1', 'inv_2'],
        isActionImplicitFilter: selected,
      },
      {
        field: 'status',
        type: 'STRING',
        operation: 'EQUALS',
        value: 'backing-off',
        isActionImplicitFilter: true,
      },
    ],
  };
  await act(async () => {
    await result.current.mutateAsync({ id: 'batch', body });
  });
  return onOpenChange;
}

describe('Retry now notifications', () => {
  it.each([
    [0, 'Skipped 2 invocations that were not backing off.'],
    [1, 'Retried 1 invocation. Skipped 1 invocation that was not backing off.'],
  ] as const)(
    'reports skipped selections after %i retries',
    async (successful, message) => {
      const onOpenChange = await retry(successful);
      expect(showInfoNotification).toHaveBeenCalledExactlyOnceWith(message);
      expect(showSuccessNotification).not.toHaveBeenCalled();
      expect(onOpenChange).toHaveBeenCalledWith(false, true);
    },
  );

  it('reports an empty filter result without treating it as a selection', async () => {
    await retry(0, 0, false);
    expect(showInfoNotification).toHaveBeenCalledExactlyOnceWith(
      'No matching invocations were backing off.',
    );
    expect(showSuccessNotification).not.toHaveBeenCalled();
  });

  it('keeps failures in the dialog and excludes them from skipped counts', async () => {
    const onOpenChange = await retry(0, 1);
    expect(showInfoNotification).toHaveBeenCalledExactlyOnceWith(
      'Skipped 1 invocation that was not backing off.',
    );
    expect(showSuccessNotification).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('keeps the success notification when every selected invocation retried', async () => {
    await retry(2);
    expect(showSuccessNotification).toHaveBeenCalledExactlyOnceWith(
      'Successfully retried 2 invocations',
    );
    expect(showInfoNotification).not.toHaveBeenCalled();
  });
});
