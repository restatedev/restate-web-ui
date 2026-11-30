import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollEdgeButtons, ScrollEdgeFades } from './ScrollEdges';

function createScroller(scrollWidth: number, clientWidth: number) {
  const element = document.createElement('div');
  const metrics = { scrollLeft: 0, scrollWidth, clientWidth };
  Object.defineProperties(element, {
    scrollLeft: { configurable: true, get: () => metrics.scrollLeft },
    scrollWidth: { configurable: true, get: () => metrics.scrollWidth },
    clientWidth: { configurable: true, get: () => metrics.clientWidth },
  });
  const scrollBy = vi.fn();
  element.scrollBy = scrollBy as typeof element.scrollBy;
  const scrollTo = (left: number) => {
    metrics.scrollLeft = left;
    act(() => {
      fireEvent.scroll(element);
    });
  };
  return { element, metrics, scrollBy, scrollTo };
}

describe('ScrollEdgeButtons', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows no buttons when the content fits', () => {
    const { element } = createScroller(500, 500);
    render(
      <ScrollEdgeButtons scrollElement={element}>
        <span>Columns</span>
      </ScrollEdgeButtons>,
    );

    expect(screen.queryByRole('button', { name: 'Scroll left' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Scroll right' })).toBeNull();
  });

  it('shows a button on each side that hides content', () => {
    const { element, scrollTo } = createScroller(1000, 400);
    render(
      <ScrollEdgeButtons scrollElement={element}>
        <span>Columns</span>
      </ScrollEdgeButtons>,
    );
    const root = screen.getByText('Columns').parentElement;

    expect(screen.queryByRole('button', { name: 'Scroll left' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Scroll right' })).toBeTruthy();
    expect(root?.hasAttribute('data-scroll-start')).toBe(false);
    expect(root?.hasAttribute('data-scroll-end')).toBe(true);

    scrollTo(300);

    expect(screen.getByRole('button', { name: 'Scroll left' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Scroll right' })).toBeTruthy();
    expect(root?.hasAttribute('data-scroll-start')).toBe(true);

    scrollTo(600);

    expect(screen.getByRole('button', { name: 'Scroll left' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Scroll right' })).toBeNull();
    expect(root?.hasAttribute('data-scroll-end')).toBe(false);
  });

  it('scrolls by most of the visible width', () => {
    const { element, scrollBy, scrollTo } = createScroller(1000, 400);
    render(<ScrollEdgeButtons scrollElement={element} />);

    fireEvent.click(screen.getByRole('button', { name: 'Scroll right' }));
    expect(scrollBy).toHaveBeenLastCalledWith({
      left: 320,
      behavior: 'smooth',
    });

    scrollTo(600);
    fireEvent.click(screen.getByRole('button', { name: 'Scroll left' }));
    expect(scrollBy).toHaveBeenLastCalledWith({
      left: -320,
      behavior: 'smooth',
    });
  });

  it('jumps without animation when motion is reduced', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
      })),
    );
    const { element, scrollBy } = createScroller(1000, 400);
    render(<ScrollEdgeButtons scrollElement={element} />);

    fireEvent.click(screen.getByRole('button', { name: 'Scroll right' }));

    expect(scrollBy).toHaveBeenLastCalledWith({ left: 320, behavior: 'auto' });
  });
});

describe('ScrollEdgeFades', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fades only the sides that hide content', () => {
    const { element, scrollTo } = createScroller(1000, 400);
    render(
      <ScrollEdgeFades scrollElement={element}>
        <span>Rows</span>
      </ScrollEdgeFades>,
    );
    const root = screen.getByText('Rows').parentElement;
    const fades = () =>
      Array.from(root?.querySelectorAll(':scope > [aria-hidden]') ?? []);

    expect(fades()).toHaveLength(1);
    expect(fades()[0]?.className).toContain('right-0');

    scrollTo(300);
    expect(fades()).toHaveLength(2);

    scrollTo(600);
    expect(fades()).toHaveLength(1);
    expect(fades()[0]?.className).toContain('left-0');
  });
});
