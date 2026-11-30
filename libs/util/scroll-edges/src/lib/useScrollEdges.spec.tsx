import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useScrollEdges } from './useScrollEdges';

const observers: {
  callback: ResizeObserverCallback;
  targets: Element[];
  disconnected: boolean;
}[] = [];

function createScroller(scrollWidth: number, clientWidth: number) {
  const element = document.createElement('div');
  const content = document.createElement('div');
  element.append(content);
  const metrics = { scrollLeft: 0, scrollWidth, clientWidth };
  Object.defineProperties(element, {
    scrollLeft: { configurable: true, get: () => metrics.scrollLeft },
    scrollWidth: { configurable: true, get: () => metrics.scrollWidth },
    clientWidth: { configurable: true, get: () => metrics.clientWidth },
  });
  return { element, content, metrics };
}

function notifyResize(target: Element) {
  const observer = observers.find(
    ({ targets, disconnected }) => !disconnected && targets.includes(target),
  );
  if (!observer) throw new Error('Element is not observed');
  act(() => observer.callback([], {} as ResizeObserver));
}

describe('useScrollEdges', () => {
  beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private entry: (typeof observers)[number];
        constructor(callback: ResizeObserverCallback) {
          this.entry = { callback, targets: [], disconnected: false };
          observers.push(this.entry);
        }
        observe(target: Element) {
          this.entry.targets.push(target);
        }
        unobserve() {
          return undefined;
        }
        disconnect() {
          this.entry.disconnected = true;
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports no edges without an element', () => {
    const { result } = renderHook(() => useScrollEdges(null));

    expect(result.current).toEqual({ start: false, end: false });
  });

  it('reports the sides that hide content as the element scrolls', () => {
    const { element, metrics } = createScroller(1000, 400);
    const { result } = renderHook(() => useScrollEdges(element));

    expect(result.current).toEqual({ start: false, end: true });

    metrics.scrollLeft = 300;
    act(() => {
      fireEvent.scroll(element);
    });
    expect(result.current).toEqual({ start: true, end: true });

    metrics.scrollLeft = 599;
    act(() => {
      fireEvent.scroll(element);
    });
    expect(result.current).toEqual({ start: true, end: false });
  });

  it('updates when the element or its content resizes', () => {
    const { element, content, metrics } = createScroller(400, 400);
    const { result } = renderHook(() => useScrollEdges(element));

    expect(result.current).toEqual({ start: false, end: false });

    metrics.scrollWidth = 900;
    notifyResize(content);
    expect(result.current).toEqual({ start: false, end: true });

    metrics.clientWidth = 900;
    notifyResize(element);
    expect(result.current).toEqual({ start: false, end: false });
  });

  it('reads the edges again when the content key changes', () => {
    const { element, metrics } = createScroller(400, 400);
    const { result, rerender } = renderHook(
      ({ contentKey }) => useScrollEdges(element, contentKey),
      { initialProps: { contentKey: 1 } },
    );

    metrics.scrollWidth = 900;
    expect(result.current).toEqual({ start: false, end: false });

    rerender({ contentKey: 2 });
    expect(result.current).toEqual({ start: false, end: true });
  });

  it('stops listening once the element is gone', () => {
    const { element, metrics } = createScroller(1000, 400);
    const { result, rerender } = renderHook(
      ({ target }) => useScrollEdges(target),
      { initialProps: { target: element as HTMLElement | null } },
    );

    rerender({ target: null });
    expect(result.current).toEqual({ start: false, end: false });
    expect(observers.every(({ disconnected }) => disconnected)).toBe(true);

    metrics.scrollLeft = 300;
    act(() => {
      fireEvent.scroll(element);
    });
    expect(result.current).toEqual({ start: false, end: false });
  });
});
