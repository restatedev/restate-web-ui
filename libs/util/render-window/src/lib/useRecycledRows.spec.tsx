import type { VirtualItem } from '@tanstack/react-virtual';
import { fireEvent, render, renderHook } from '@testing-library/react';
import { useRecycledRows } from './useRecycledRows';

type Options = Parameters<typeof useRecycledRows>[0];

const rows = Array.from({ length: 30 }, (_, index): VirtualItem => ({
  key: index,
  index,
  start: index * 36,
  end: (index + 1) * 36,
  size: 36,
  lane: 0,
}));

function options(items: VirtualItem[]): Options {
  return { items, source: {}, scrolling: true, group: () => 'run' };
}

function Rows(props: Options) {
  const slots = useRecycledRows(props);
  return (
    <>
      {slots?.map(({ id, key, handle }) => (
        <button
          key={id}
          ref={handle.measure}
          onPointerDown={handle.touch}
          onFocus={handle.touch}
        >
          {String(key)}
        </button>
      ))}
    </>
  );
}

function setup(initial: Options) {
  const { container, rerender } = render(<Rows {...initial} />);
  const nodes = () => Array.from(container.querySelectorAll('button'));
  return {
    nodes,
    keys: () => nodes().map((node) => Number(node.textContent)),
    update: (items: VirtualItem[], changes?: Partial<Options>) =>
      rerender(<Rows {...initial} items={items} {...changes} />),
  };
}

describe('useRecycledRows', () => {
  it('reuses DOM nodes only for the same group in either direction', () => {
    const { nodes, keys, update } = setup({
      ...options(rows.slice(0, 3)),
      group: ({ index }) => ['run', 'call', undefined][index % 3],
    });
    const [run, call, excluded] = nodes();

    update(rows.slice(4, 7));
    expect(keys()).toEqual([4, 5, 6]);
    expect(nodes()[0]).toBe(call);
    expect(nodes()[2]).toBe(run);
    expect(excluded!.isConnected).toBe(false);

    update(rows.slice(0, 3));
    expect(keys()).toEqual([0, 1, 2]);
    expect(nodes()[0]).toBe(run);
    expect(nodes()[1]).toBe(call);
  });

  it('keeps document order and retained nodes when reversing, growing and shrinking', () => {
    const { nodes, keys, update } = setup(options(rows.slice(0, 6)));
    for (const [start, end] of [
      [3, 10],
      [5, 9],
      [1, 8],
      [0, 4],
      [15, 23],
      [12, 18],
      [0, 0],
      [2, 5],
    ] as const) {
      const before = nodes();
      const retained = new Map(before.map((node) => [node.textContent, node]));
      const items = rows.slice(start, end);
      update(items);
      expect(keys()).toEqual(items.map((item) => item.key));
      const after = nodes();
      expect(after.filter((node) => before.includes(node))).toHaveLength(
        Math.min(before.length, after.length),
      );
      for (const node of after) {
        const previous = retained.get(node.textContent);
        if (previous) expect(node).toBe(previous);
      }
    }
  });

  it('keeps physical slots referentially stable for memoized rows', () => {
    const initial = options(rows.slice(0, 5));
    const { result, rerender } = renderHook(
      (props: Options) => useRecycledRows(props),
      { initialProps: initial },
    );
    const first = result.current!;
    rerender({ ...initial, scrolling: false });
    expect(result.current).toBe(first);

    rerender({ ...initial, items: rows.slice(2, 7) });
    for (const slot of first.slice(2)) {
      expect(result.current!.find(({ key }) => key === slot.key)).toBe(slot);
    }
    rerender({ ...initial, source: undefined });
    expect(result.current).toBeUndefined();
  });

  it('excludes touched, focused and protected keys on both sides of a jump', () => {
    const { nodes, update } = setup(options(rows.slice(0, 4)));
    const [pressed, focused, protectedRow, free] = nodes();
    fireEvent.pointerDown(pressed!);
    focused!.focus();

    update(rows.slice(4, 8), { protectedKey: (key) => key === 2 || key === 4 });
    expect(pressed!.isConnected).toBe(false);
    expect(focused!.isConnected).toBe(false);
    expect(protectedRow!.isConnected).toBe(false);
    expect(nodes()).toContain(free);
    expect(nodes()[0]).not.toBe(free);
  });

  it('does not reassign outgoing nodes when idle or switching sources', () => {
    const { nodes, update } = setup(options(rows.slice(0, 2)));
    const [first, second] = nodes();
    update(rows.slice(1, 3), { scrolling: false });
    expect(first!.isConnected).toBe(false);
    expect(nodes()[0]).toBe(second);

    const third = nodes()[1]!;
    update(rows.slice(2, 4), { source: {} });
    expect(second!.isConnected).toBe(false);
    expect(nodes()[0]).toBe(third);
  });

  it('preserves focus when custom row keys move within a new source', () => {
    const { nodes, keys, update } = setup(options(rows.slice(0, 3)));
    const focused = nodes()[0]!;
    focused.focus();
    update(rows.slice(0, 4), {
      source: {},
      getKey: ({ index }) => [1, 0, undefined, 2][index],
    });
    expect(keys()).toEqual([1, 0, 2]);
    expect(nodes()[1]).toBe(focused);
    expect(document.activeElement).toBe(focused);
  });

  it('keeps an interacted row out of the pool after sorting reattaches the observer', () => {
    const observer = {
      observe: vi.fn(),
      unobserve: vi.fn(),
      disconnect: vi.fn(),
    };
    const { nodes, update } = setup({ ...options(rows.slice(0, 2)), observer });
    const pressed = nodes()[0]!;
    fireEvent.pointerDown(pressed);
    const sorted = {};
    const getKey = ({ index }: VirtualItem) => [1, 0, 2, 3][index];
    update(rows.slice(0, 2), { source: sorted, getKey });
    expect(nodes()[1]).toBe(pressed);
    update(rows.slice(2, 4), { source: sorted, getKey });
    expect(pressed.isConnected).toBe(false);
  });

  it('reobserves a recycled node at its new index and releases it on removal', () => {
    const observer = {
      observe: vi.fn(),
      unobserve: vi.fn(),
      disconnect: vi.fn(),
    };
    const { nodes, update } = setup({ ...options(rows.slice(0, 1)), observer });
    const node = nodes()[0]!;
    update(rows.slice(1, 2));
    expect(nodes()[0]).toBe(node);
    expect(observer.unobserve).toHaveBeenCalledWith(node);
    expect(observer.observe).toHaveBeenCalledTimes(2);
    expect(observer.observe).toHaveBeenLastCalledWith(node, {
      box: 'border-box',
    });

    update([]);
    expect(observer.unobserve).toHaveBeenCalledTimes(2);
  });
});
