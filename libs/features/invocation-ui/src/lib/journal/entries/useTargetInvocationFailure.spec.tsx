import { act, renderHook } from '@testing-library/react';
import type { PropsWithChildren, ReactNode } from 'react';
import { JournalEntriesContext } from '../JournalContext';
import { COMPACT_DETAIL } from '../useJournalDetail';
import {
  TARGET_FAILURE_SETTLE_MS,
  useTargetInvocationFailure,
} from './useTargetInvocationFailure';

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

let notifyVisibility: IntersectionObserverCallback | undefined;
const observed = new Set<Element>();

class FakeIntersectionObserver {
  constructor(callback: IntersectionObserverCallback) {
    notifyVisibility = callback;
  }
  observe(element: Element) {
    observed.add(element);
  }
  unobserve(element: Element) {
    observed.delete(element);
  }
  disconnect() {
    observed.clear();
  }
}

let targetStatus: string | undefined;

beforeAll(() => {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.useFakeTimers();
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

afterEach(() => {
  vi.useRealTimers();
});

function renderOnRow(wrapper?: (props: PropsWithChildren) => ReactNode) {
  const row = document.createElement('div');
  const hook = renderHook(
    () => useTargetInvocationFailure('inv_child', 'inv_parent'),
    { wrapper },
  );
  act(() => hook.result.current.ref(row));
  return { ...hook, row };
}

function setVisible(row: Element, isIntersecting: boolean) {
  act(() =>
    notifyVisibility?.(
      [{ target: row, isIntersecting } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    ),
  );
}

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

it('loads the error once the row has stayed on screen', () => {
  targetStatus = 'backing-off';
  const { result, row } = renderOnRow();

  setVisible(row, true);
  wait(TARGET_FAILURE_SETTLE_MS - 1);
  expect(result.current.failure).toBeUndefined();

  wait(1);
  expect(result.current.failure).toEqual({
    invocationId: 'inv_child',
    title: 'Waiting on an invocation that is backing off after a failure',
    message: 'Connection refused',
    restateCode: 'RT0010',
    stacktrace: undefined,
  });
  expect(apiHooks.useGetTransientError).toHaveBeenLastCalledWith(
    'inv_child',
    expect.objectContaining({
      enabled: true,
      refetchOnWindowFocus: false,
    }),
  );
});

it('loads nothing for rows that scroll past', () => {
  targetStatus = 'backing-off';
  const { result, row } = renderOnRow();

  setVisible(row, true);
  wait(TARGET_FAILURE_SETTLE_MS / 2);
  setVisible(row, false);
  wait(TARGET_FAILURE_SETTLE_MS * 4);

  expect(result.current.failure).toBeUndefined();
  expect(apiHooks.useGetTransientError).not.toHaveBeenCalledWith(
    'inv_child',
    expect.objectContaining({ enabled: true }),
  );
});

it('loads the error that paused the target', () => {
  targetStatus = 'paused';
  const { result, row } = renderOnRow();

  setVisible(row, true);
  wait(TARGET_FAILURE_SETTLE_MS);

  expect(result.current.failure).toEqual({
    invocationId: 'inv_child',
    title: 'Waiting on a paused invocation',
    message: 'Gave up after 10 attempts',
    restateCode: undefined,
    stacktrace: 'at handler',
  });
});

it('preserves the child command for a confirmed mismatch', () => {
  targetStatus = 'paused';
  apiHooks.useGetPausedError.mockReturnValue({
    data: {
      message: 'Unexpected command',
      relatedRestateErrorCode: 'RT0016',
      relatedCommandIndex: 6,
    },
  });
  const { result } = renderOnRow();
  expect(result.current.failure).toMatchObject({
    invocationId: 'inv_child',
    commandIndex: 6,
    kind: 'journal-mismatch',
  });
});

it('does not watch rows whose target has no problem', () => {
  targetStatus = 'suspended';
  const { result, row } = renderOnRow();

  expect(observed.has(row)).toBe(false);
  expect(result.current.failure).toBeUndefined();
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

  renderOnRow(wrapper);

  expect(apiHooks.useGetInvocationStatusDetails).toHaveBeenLastCalledWith(
    'inv_child',
    'inv_root',
  );
});
