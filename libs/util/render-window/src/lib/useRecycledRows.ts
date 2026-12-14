import type { VirtualItem } from '@tanstack/react-virtual';
import { useLayoutEffect, useState, type RefCallback } from 'react';

type RowKey = VirtualItem['key'];

interface Options {
  items: VirtualItem[];
  source: object | undefined;
  scrolling: boolean;
  group: (item: VirtualItem) => string | undefined;
  getKey?: (item: VirtualItem) => RowKey | undefined;
  protectedKey?: (key: RowKey) => boolean;
  observer?: ResizeObserver;
}

export interface RowSlot {
  id: number;
  key: RowKey;
  item: VirtualItem;
  group?: string;
  handle: ReturnType<typeof trackRow>;
}

interface Pool {
  slots: RowSlot[];
  physical: RowSlot[];
  items: VirtualItem[];
  source: Options['source'];
  next: number;
  place: Set<number>;
}

function trackRow(
  nodes: Map<number, HTMLElement>,
  id: number,
  observer?: ResizeObserver,
) {
  let touched = false;
  const measure: RefCallback<HTMLElement> = (element) => {
    if (!element) return;
    nodes.set(id, element);
    observer?.observe(element, { box: 'border-box' });
    return () => {
      nodes.delete(id);
      observer?.unobserve(element);
    };
  };
  return {
    measure,
    touch() {
      touched = true;
    },
    wasTouched: () => touched,
  };
}

function reconcile(
  previous: Pool,
  { items, source, scrolling, group, getKey, protectedKey, observer }: Options,
  nodes: Map<number, HTMLElement>,
): Pool {
  const prior = new Map(previous.slots.map((slot) => [slot.key, slot]));
  const keys = items.map((item) => (getKey ? getKey(item) : item.key));
  const free = new Map<string, RowSlot[]>();
  const same = previous.source === source;
  if (scrolling && same) {
    const retained = new Set(keys);
    for (const slot of previous.slots) {
      if (
        !slot.group ||
        retained.has(slot.key) ||
        slot.handle.wasTouched() ||
        protectedKey?.(slot.key)
      ) {
        continue;
      }
      let bucket = free.get(slot.group);
      if (!bucket) {
        bucket = [];
        free.set(slot.group, bucket);
      }
      bucket.push(slot);
    }
  }
  const slots: RowSlot[] = [];
  const place = new Set<number>();
  let next = previous.next;
  for (const [i, item] of items.entries()) {
    const key = keys[i];
    if (key === undefined) continue;
    const old = prior.get(key);
    if (same && old?.item === item) {
      slots.push(old);
      continue;
    }
    const kind =
      (old && (!old.group || old.handle.wasTouched())) || protectedKey?.(key)
        ? undefined
        : group(item);
    const reused = old ?? (kind ? free.get(kind)?.pop() : undefined);
    const id = reused?.id ?? next++;
    if (!old || !same) place.add(id);
    const handle =
      reused && (!observer || reused.item.index === item.index)
        ? reused.handle
        : trackRow(nodes, id, observer);
    slots.push({ id, key, item, group: kind, handle });
  }
  const physical = [...slots].sort((a, b) => a.id - b.id);
  return { items, slots, physical, next, source, place };
}

function orderRows(
  slots: RowSlot[],
  nodes: Map<number, HTMLElement>,
  place: Set<number>,
) {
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
    if (place.has(slot.id) && node.nextElementSibling !== anchor) {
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

const empty: Pool = {
  slots: [],
  physical: [],
  next: 0,
  source: undefined,
  items: [],
  place: new Set(),
};

export function useRecycledRows(options: Options) {
  const [nodes] = useState(() => new Map<number, HTMLElement>());
  const [previous, setPrevious] = useState(empty);
  useLayoutEffect(() => {
    if (previous.place.size) orderRows(previous.slots, nodes, previous.place);
  }, [previous, nodes]);
  if (!options.source) {
    if (previous !== empty) setPrevious(empty);
    return undefined;
  }
  if (previous.items === options.items && previous.source === options.source) {
    return previous.physical;
  }
  const current = reconcile(previous, options, nodes);
  setPrevious(current);
  return current.physical;
}
