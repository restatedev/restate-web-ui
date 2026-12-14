import { useLayoutEffect, useMemo, useState, type RefCallback } from 'react';
import type { VirtualItem, Virtualizer } from '@tanstack/react-virtual';
import type { Key } from 'react-aria-components';
import type { FlatBody } from './FlatRow';

interface Slot {
  id: number;
  key: Key;
  item: VirtualItem;
  reusable: boolean;
  place: boolean;
  measure: RefCallback<HTMLElement>;
}

interface SlotWindow {
  slots: Slot[];
  items: VirtualItem[];
  body?: FlatBody;
  next: number;
}

function trackRow(
  observer: ResizeObserver,
  nodes: Map<number, HTMLElement>,
  id: number,
): RefCallback<HTMLElement> {
  return (element) => {
    if (!element) return;
    nodes.set(id, element);
    observer.observe(element, { box: 'border-box' });
    return () => {
      nodes.delete(id);
      observer.unobserve(element);
    };
  };
}

function reconcile(
  previous: SlotWindow,
  items: VirtualItem[],
  body: FlatBody,
  liveKeys: ReadonlySet<Key>,
  focused: Key | null | undefined,
  scrolling: boolean,
  observer: ResizeObserver,
  nodes: Map<number, HTMLElement>,
): SlotWindow {
  const prior = new Map(previous.slots.map((slot) => [slot.key, slot]));
  const keys = new Set(
    items.map((item) => body.collection.rows[item.index]?.key),
  );
  const free =
    scrolling && previous.body === body
      ? previous.slots.filter(
          ({ key, reusable }) =>
            reusable && !liveKeys.has(key) && focused !== key && !keys.has(key),
        )
      : [];
  let next = previous.next;
  let recycled = 0;
  const slots: Slot[] = [];
  for (const item of items) {
    const row = body.collection.rows[item.index];
    if (!row) continue;
    const key = row.key;
    const old = prior.get(key);
    const reusable =
      (old?.reusable ?? true) &&
      !liveKeys.has(key) &&
      focused !== key &&
      !!body.canRecycle?.(row);
    const id =
      old?.id ?? (reusable ? free[recycled++]?.id : undefined) ?? next++;
    slots.push({
      id,
      item,
      key,
      reusable,
      place: !old || previous.body !== body,
      measure:
        old && old.item.index === item.index
          ? old.measure
          : trackRow(observer, nodes, id),
    });
  }
  return { items, slots, next, body };
}

function orderRows(slots: Slot[], nodes: Map<number, HTMLElement>) {
  const active = document.activeElement;
  const pinned =
    active && active !== document.body
      ? slots.findIndex(({ id }) => nodes.get(id)?.contains(active))
      : -1;
  let anchor: HTMLElement | null = null;
  for (let i = slots.length - 1; i >= 0; i--) {
    const slot = slots[i]!;
    const node = nodes.get(slot.id);
    if (!node?.parentElement) continue;
    if (slot.place && node.nextElementSibling !== anchor) {
      const parent = node.parentElement;
      if (parent.moveBefore) parent.moveBefore(node, anchor);
      else if (pinned === i) {
        let start = node;
        for (const later of slots.slice(i + 1)) {
          const sibling = nodes.get(later.id);
          if (!sibling) continue;
          if (start.nextElementSibling !== sibling)
            parent.insertBefore(sibling, start.nextElementSibling);
          start = sibling;
        }
      } else parent.insertBefore(node, anchor);
    }
    anchor = node;
  }
}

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
  const [nodes] = useState(() => new Map<number, HTMLElement>());
  const [previous, setPrevious] = useState<SlotWindow>({
    slots: [],
    items: [],
    next: 0,
  });
  useLayoutEffect(() => {
    if (enabled) orderRows(previous.slots, nodes);
  }, [previous, nodes, enabled]);
  if (!enabled || !observer || !body) {
    if (previous.body) setPrevious({ slots: [], items: [], next: 0 });
    return undefined;
  }
  const items = virtualizer.getVirtualItems();
  let current = previous;
  if (items !== previous.items || body !== previous.body) {
    current = reconcile(
      previous,
      items,
      body,
      liveKeys,
      focused,
      virtualizer.isScrolling,
      observer,
      nodes,
    );
    setPrevious(current);
  }
  function touch(key: Key) {
    setPrevious((state) => {
      if (!state.slots.some((slot) => slot.key === key && slot.reusable))
        return state;
      return {
        ...state,
        slots: state.slots.map((slot) =>
          slot.key === key ? { ...slot, reusable: false } : slot,
        ),
      };
    });
  }
  return { slots: [...current.slots].sort((a, b) => a.id - b.id), touch };
}
