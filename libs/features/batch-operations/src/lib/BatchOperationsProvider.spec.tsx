import { act, cleanup, renderHook } from '@testing-library/react';
import { BatchOperationDialog } from './BatchOperationDialog';
import {
  BatchOperationsProvider,
  useBatchOperations,
} from './BatchOperationsProvider';

vi.mock('./BatchOperationDialog', () => ({
  BatchOperationDialog: vi.fn(() => null),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('BatchOperationsProvider', () => {
  const backingOff = {
    field: 'status',
    type: 'STRING',
    operation: 'EQUALS',
    value: 'backing-off',
    isActionImplicitFilter: true,
  };

  it('limits Retry now to backing-off invocations in a mixed selection', () => {
    const { result } = renderHook(useBatchOperations, {
      wrapper: BatchOperationsProvider,
    });
    const invocationIds = ['inv-paused', 'inv-backing-off'];

    act(() => result.current.batchRetryNow({ invocationIds }));

    const state = vi.mocked(BatchOperationDialog).mock.calls[0]?.[0].state;
    expect(state?.type).toBe('retry-now');
    expect(state?.params).toEqual({
      filters: [
        {
          field: 'id',
          type: 'STRING_LIST',
          operation: 'IN',
          value: invocationIds,
          isActionImplicitFilter: true,
        },
        backingOff,
      ],
    });
  });

  it('keeps the existing scope when retrying all matching invocations', () => {
    const { result } = renderHook(useBatchOperations, {
      wrapper: BatchOperationsProvider,
    });
    const scope = {
      field: 'scope',
      type: 'STRING',
      operation: 'EQUALS',
      value: 'team',
    } as const;

    act(() => result.current.batchRetryNow({ filters: [scope] }));

    const state = vi.mocked(BatchOperationDialog).mock.calls[0]?.[0].state;
    expect(state?.params).toEqual({ filters: [scope, backingOff] });
  });
});
