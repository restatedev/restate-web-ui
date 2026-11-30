import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { useInvocationSelection } from './useInvocationSelection';

const rowsAB = [{ id: 'a' }, { id: 'b' }];

describe('useInvocationSelection', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient();
  });

  function wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }

  function setup() {
    return renderHook(
      ({ rows, resetKey }) => useInvocationSelection(rows, resetKey),
      { wrapper, initialProps: { rows: rowsAB, resetKey: 'list' } },
    );
  }

  it('keeps the selection when the same list refreshes', () => {
    const { result, rerender } = setup();
    act(() => result.current.setSelectedIds(new Set(['a'])));

    rerender({ rows: [{ id: 'a' }, { id: 'b' }], resetKey: 'list' });

    expect(result.current.selectedIds).toEqual(new Set(['a']));
  });

  it('drops rows that are no longer in the list', () => {
    const { result, rerender } = setup();
    act(() => result.current.setSelectedIds(new Set(['a', 'b'])));

    rerender({ rows: [{ id: 'b' }], resetKey: 'list' });

    expect(result.current.selectedIds).toEqual(new Set(['b']));
  });

  it('does not select a row again when it comes back', () => {
    const { result, rerender } = setup();
    act(() => result.current.setSelectedIds(new Set(['a', 'b'])));

    rerender({ rows: [{ id: 'b' }], resetKey: 'list' });
    rerender({ rows: rowsAB, resetKey: 'list' });

    expect(result.current.selectedIds).toEqual(new Set(['b']));
  });

  it('clears the selection when the filters change', () => {
    const { result, rerender } = setup();
    act(() => result.current.setSelectedIds(new Set(['a'])));

    rerender({ rows: rowsAB, resetKey: 'other-filters' });

    expect(result.current.selectedIds).toEqual(new Set());
  });

  it('clears the selection after a batch action', async () => {
    const { result } = setup();
    act(() => result.current.setSelectedIds(new Set(['a'])));
    let finish: () => void = () => undefined;
    const mutation = client.getMutationCache().build(client, {
      mutationFn: () => new Promise<void>((resolve) => (finish = resolve)),
      meta: { path: '/query/invocations/kill' },
    });

    const running = act(() => mutation.execute(undefined));
    await waitFor(() => expect(finish).not.toBe(undefined));
    expect(result.current.selectedIds).toEqual(new Set(['a']));
    finish();
    await running;

    await waitFor(() => expect(result.current.selectedIds).toEqual(new Set()));
  });
});
