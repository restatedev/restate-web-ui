import type { Range, VirtualizerOptions } from '@tanstack/react-virtual';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createScrollSpeed } from './scrollSpeed';
import {
  useGrowRenderWindowWhenIdle,
  useRenderWindow,
  type RenderWindowOptions,
} from './useRenderWindow';
import { useQuietWindowVirtualizer } from './useQuietWindowVirtualizer';

interface WindowedRowsOptions extends Pick<
  VirtualizerOptions<Window, Element>,
  'getItemKey' | 'count' | 'scrollMargin' | 'estimateSize'
> {
  options: RenderWindowOptions;
  lead: number;
  batch?: number;
  maxNewRows?: number;
  recycle?: boolean;
  persistedIndexes?: number[];
  isLive?: boolean;
}

export function useWindowedRows({
  count,
  getItemKey,
  scrollMargin,
  estimateSize,
  options,
  lead,
  batch,
  maxNewRows,
  recycle,
  persistedIndexes,
  isLive = false,
}: WindowedRowsOptions) {
  const renderWindow = useRenderWindow(options);
  const mergedRef = useRef<{
    base: number[];
    persisted: number[];
    result: number[];
  } | null>(null);
  const {
    rangeExtractor: windowRangeExtractor,
    follow,
    windowRef,
    setTarget,
  } = renderWindow;
  const [speed] = useState(createScrollSpeed);
  const rangeExtractor = useCallback(
    (range: Range) => {
      let indexes: number[];
      const current = windowRef.current;
      if (current && current.end < range.count && speed.isFast()) {
        if (maxNewRows !== undefined) {
          speed.afterFastScroll(() => {
            const latest = windowRef.current;
            if (!latest) return;
            setTarget({
              start: latest.start,
              end: latest.end,
              fromVersion: latest.version,
            });
          });
        }
        const capacity = range.endIndex - range.startIndex + 1 + 2 * lead;
        const maxSize =
          maxNewRows === undefined
            ? capacity
            : Math.min(capacity, current.indexes.length);
        indexes = follow(
          range,
          lead,
          maxNewRows,
          recycle ? maxSize : undefined,
          batch,
        );
      } else {
        indexes = windowRangeExtractor(range);
      }
      let result = indexes;
      if (persistedIndexes?.length) {
        const merged = mergedRef.current;
        if (
          merged &&
          merged.base === indexes &&
          merged.persisted === persistedIndexes
        ) {
          result = merged.result;
        } else {
          const first = indexes[0] ?? 0;
          const last = indexes.at(-1) ?? -1;
          const outside = persistedIndexes.filter(
            (index) => index < first || index > last,
          );
          result = outside.length
            ? [...indexes, ...outside].sort((a, b) => a - b)
            : indexes;
          mergedRef.current = {
            base: indexes,
            persisted: persistedIndexes,
            result,
          };
        }
      }
      return result;
    },
    [
      windowRangeExtractor,
      speed,
      follow,
      windowRef,
      setTarget,
      persistedIndexes,
      batch,
      lead,
      maxNewRows,
      recycle,
    ],
  );
  const virtualizer = useQuietWindowVirtualizer({
    observeElementOffset: speed.observe,
    count,
    estimateSize,
    getItemKey,
    scrollMargin,
    rangeExtractor,
  });
  const { scrollStateRef } = renderWindow;
  useLayoutEffect(() => {
    scrollStateRef.current = virtualizer;
  }, [scrollStateRef, virtualizer]);
  useGrowRenderWindowWhenIdle(
    renderWindow,
    virtualizer.isScrolling,
    count,
    isLive,
  );
  return virtualizer;
}
