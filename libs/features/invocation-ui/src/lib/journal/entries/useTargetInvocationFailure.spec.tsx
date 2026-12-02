import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { JournalEntriesContext } from '../JournalContext';
import { COMPACT_DETAIL } from '../useJournalDetail';
import { useTargetInvocationFailure } from './useTargetInvocationFailure';

const apiHooks = vi.hoisted(() => ({
  useGetInvocationStatusDetails: vi.fn(),
  useGetTransientError: vi.fn(),
  useGetPausedError: vi.fn(),
}));

vi.mock('@restate/data-access-admin-api-hooks', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@restate/data-access-admin-api-hooks')
  >()),
  ...apiHooks,
}));

let targetStatus: string | undefined;

beforeEach(() => {
  targetStatus = undefined;
  apiHooks.useGetInvocationStatusDetails.mockImplementation(
    (invocationId?: string) => ({
      data: invocationId && targetStatus ? { status: targetStatus } : undefined,
    }),
  );
  apiHooks.useGetTransientError.mockImplementation(
    (_invocationId: string, options?: { enabled?: boolean }) => ({
      data: options?.enabled
        ? { message: 'Connection refused', relatedRestateErrorCode: 'RT0010' }
        : undefined,
    }),
  );
  apiHooks.useGetPausedError.mockImplementation(
    (_invocationId: string, options?: { enabled?: boolean }) => ({
      data: options?.enabled
        ? { message: 'Gave up after 10 attempts', stack: 'at handler' }
        : undefined,
    }),
  );
});

it('returns the last transient error of a backing-off target', () => {
  targetStatus = 'backing-off';

  const { result } = renderHook(() =>
    useTargetInvocationFailure('inv_child', 'inv_parent'),
  );

  expect(result.current).toEqual({
    title: 'Waiting on an invocation that is backing off after a failure',
    message: 'Connection refused',
    restateCode: 'RT0010',
    stacktrace: undefined,
  });
});

it('returns the error that paused the target', () => {
  targetStatus = 'paused';

  const { result } = renderHook(() =>
    useTargetInvocationFailure('inv_child', 'inv_parent'),
  );

  expect(result.current).toEqual({
    title: 'Waiting on a paused invocation',
    message: 'Gave up after 10 attempts',
    restateCode: undefined,
    stacktrace: 'at handler',
  });
});

it('loads no error while the target has no problem', () => {
  targetStatus = 'suspended';

  const { result } = renderHook(() =>
    useTargetInvocationFailure('inv_child', 'inv_parent'),
  );

  expect(result.current).toBeUndefined();
  expect(apiHooks.useGetTransientError).toHaveBeenLastCalledWith(
    'inv_child',
    expect.objectContaining({ enabled: false }),
  );
  expect(apiHooks.useGetPausedError).toHaveBeenLastCalledWith(
    'inv_child',
    expect.objectContaining({ enabled: false }),
  );
});

it('reads the target status checked for the journal page', () => {
  targetStatus = 'backing-off';
  const wrapper = ({ children }: PropsWithChildren) => (
    <JournalEntriesContext.Provider
      value={{ detail: COMPACT_DETAIL, referenceInvocationId: 'inv_root' }}
    >
      {children}
    </JournalEntriesContext.Provider>
  );

  renderHook(() => useTargetInvocationFailure('inv_child', 'inv_parent'), {
    wrapper,
  });

  expect(apiHooks.useGetInvocationStatusDetails).toHaveBeenLastCalledWith(
    'inv_child',
    'inv_root',
  );
});
