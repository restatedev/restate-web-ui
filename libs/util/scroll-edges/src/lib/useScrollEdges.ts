import { useEffect, useState } from 'react';

const EDGE_TOLERANCE = 2;

export interface ScrollEdges {
  start: boolean;
  end: boolean;
}

const NO_EDGES: ScrollEdges = { start: false, end: false };

export function useScrollEdges(
  element: HTMLElement | null,
  contentKey?: unknown,
): ScrollEdges {
  const [edges, setEdges] = useState(NO_EDGES);

  useEffect(() => {
    if (!element) return;
    const update = () => {
      const { scrollLeft, scrollWidth, clientWidth } = element;
      const start = scrollLeft > EDGE_TOLERANCE;
      const end = scrollWidth - clientWidth - scrollLeft > EDGE_TOLERANCE;
      setEdges((prev) =>
        prev.start === start && prev.end === end ? prev : { start, end },
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    for (const child of Array.from(element.children)) observer.observe(child);
    element.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', update);
    };
  }, [element, contentKey]);

  return element ? edges : NO_EDGES;
}
