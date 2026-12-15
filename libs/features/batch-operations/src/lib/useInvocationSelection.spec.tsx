import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { Item, useListState } from 'react-stately';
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

  function setup(rows = rowsAB) {
    const initialProps: { rows: typeof rowsAB | undefined; resetKey: string } =
      {
        rows,
        resetKey: 'list',
      };
    return renderHook(
      ({ rows, resetKey }) => useInvocationSelection(rows, resetKey),
      { wrapper, initialProps },
    );
  }

  function setupRange() {
    const rows = [...rowsAB, { id: 'c' }, { id: 'd' }];
    return renderHook(
      ({ rows }) => {
        const selection = useInvocationSelection(rows, 'list');
        const { selectionManager } = useListState({
          items: rows,
          children: (row) => <Item key={row.id}>{row.id}</Item>,
          selectionMode: 'multiple',
          selectedKeys: selection.selectedIds,
          onSelectionChange: (keys) => {
            if (keys !== 'all') selection.setSelectedIds(keys as Set<string>);
          },
        });
        return { ...selection, selectionManager };
      },
      { wrapper, initialProps: { rows } },
    );
  }

  it('extends and shrinks a range from the original React Stately anchor', () => {
    const { result } = setupRange();
    act(() => result.current.selectionManager.toggleSelection('d'));
    act(() => result.current.selectionManager.extendSelection('b'));
    expect([...result.current.selectedIds]).toEqual(['b', 'c', 'd']);
    act(() => result.current.selectionManager.extendSelection('c'));
    expect([...result.current.selectedIds]).toEqual(['c', 'd']);
  });

  it('drops the anchor when a deselected row disappears and returns', () => {
    const { result, rerender } = setupRange();
    act(() => result.current.selectionManager.toggleSelection('a'));
    act(() => result.current.selectionManager.toggleSelection('a'));
    expect(result.current.selectedIds.size).toBe(0);
    rerender({ rows: [{ id: 'b' }] });
    rerender({ rows: rowsAB });
    act(() => result.current.selectionManager.extendSelection('b'));
    expect([...result.current.selectedIds]).toEqual(['b']);
  });

  it('drops a missing range end without dropping the remaining selection', () => {
    const { result, rerender } = setupRange();
    act(() => result.current.selectionManager.toggleSelection('a'));
    act(() => result.current.selectionManager.extendSelection('c'));
    act(() => result.current.selectionManager.toggleSelection('c'));
    const selection = result.current.selectedIds;
    rerender({ rows: [...rowsAB, { id: 'c' }] });
    expect(result.current.selectedIds).toBe(selection);
    rerender({ rows: rowsAB });
    expect([...result.current.selectedIds]).toEqual(['a', 'b']);
    rerender({ rows: [...rowsAB, { id: 'c' }, { id: 'd' }] });
    act(() => result.current.selectionManager.extendSelection('d'));
    expect([...result.current.selectedIds]).toEqual(['a', 'b', 'd']);
  });

  it('does not scan the rows again when the user changes selection', () => {
    const read = vi.fn();
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      get id() {
        read();
        return String(i);
      },
    }));
    const { result } = setup(rows);
    read.mockClear();
    const selection = new Set(['42']);
    act(() => result.current.setSelectedIds(selection));
    expect(result.current.selectedIds).toBe(selection);
    act(() => result.current.setSelectedIds(new Set(['9999', '42'])));
    expect([...result.current.selectedIds]).toEqual(['42', '9999']);
    expect(read).not.toHaveBeenCalled();
  });

  it('temporarily hides the selection while the same list is loading', () => {
    const { result, rerender } = setup();
    const selection = new Set(['b']);
    act(() => result.current.setSelectedIds(selection));
    rerender({ rows: undefined, resetKey: 'list' });
    expect(result.current.selectedIds.size).toBe(0);
    rerender({ rows: rowsAB, resetKey: 'list' });
    expect(result.current.selectedIds).toBe(selection);
  });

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
    const gate = Promise.withResolvers<void>();
    const mutation = client.getMutationCache().build(client, {
      mutationFn: () => gate.promise,
      meta: { path: '/query/invocations/kill' },
    });

    const beforeBatch = result.current;
    const running = mutation.execute(undefined);
    await waitFor(() => expect(result.current).not.toBe(beforeBatch));
    expect(result.current.selectedIds).toEqual(new Set(['a']));
    await act(async () => {
      gate.resolve();
      await running;
    });

    await waitFor(() => expect(result.current.selectedIds).toEqual(new Set()));
  });
});
