import { useMemo } from 'react';
import { useRecycledRows } from '@restate/util-render-window';
import type { Virtualizer } from '@tanstack/react-virtual';
import type { Key } from 'react-aria-components';
import type { FlatBody } from './FlatRow';

export function useRowSlots(
  virtualizer: Virtualizer<Window, Element>,
  body: FlatBody | undefined,
  liveKeys: ReadonlySet<Key>,
  focused: Key | null | undefined,
) {
  const enabled = !!body?.canRecycle;
  const observer = useMemo(
    () =>
      !enabled || typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((entries) => {
            for (const entry of entries) {
              const index = virtualizer.indexFromElement(entry.target);
              const height =
                entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
              if (entry.target.isConnected && height > 0)
                virtualizer.resizeItem(index, Math.round(height));
            }
          }),
    [enabled, virtualizer],
  );
  return useRecycledRows({
    items: virtualizer.getVirtualItems(),
    source: observer ? body : undefined,
    observer: observer ?? undefined,
    scrolling: virtualizer.isScrolling,
    getKey: (item) => body?.collection.rows[item.index]?.key,
    group: (item) => {
      const row = body?.collection.rows[item.index];
      return row && body?.canRecycle?.(row) ? 'static' : undefined;
    },
    protectedKey: (key) =>
      key === focused || (typeof key !== 'bigint' && liveKeys.has(key)),
  });
}
