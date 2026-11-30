import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { ContentPanel } from './ContentPanel';

const TAB_WIDTH = 100;
const strip = { width: 300, scrollLeft: 0 };
const pendingObservers = new Set<ResizeObserverMock>();
const activeObservers = new Set<ResizeObserverMock>();

class ResizeObserverMock implements ResizeObserver {
  callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe() {
    activeObservers.add(this);
    pendingObservers.add(this);
  }
  unobserve = vi.fn();
  disconnect() {
    activeObservers.delete(this);
    pendingObservers.delete(this);
  }
}

function renderedTabs() {
  return Array.from(document.querySelectorAll('[role="tablist"] [role="tab"]'));
}

function maxScrollLeft() {
  return Math.max(0, renderedTabs().length * TAB_WIDTH - strip.width);
}

function currentScrollLeft() {
  return Math.min(strip.scrollLeft, maxScrollLeft());
}

const scrollBy = vi.fn(({ left = 0 }: ScrollToOptions) => {
  strip.scrollLeft = Math.min(
    maxScrollLeft(),
    Math.max(0, currentScrollLeft() + left),
  );
});

function layoutRect(element: Element) {
  if (element.matches('[role="tab"]')) {
    const left =
      renderedTabs().indexOf(element) * TAB_WIDTH - currentScrollLeft();
    return new DOMRect(left, 0, TAB_WIDTH, 32);
  }
  if (element.querySelector(':scope > [role="tablist"]')) {
    return new DOMRect(0, 0, strip.width, 40);
  }
  return new DOMRect();
}

function nextFrame() {
  act(() => {
    vi.advanceTimersToNextFrame();
    for (const observer of Array.from(pendingObservers)) {
      pendingObservers.delete(observer);
      observer.callback([], observer);
    }
  });
}

function resizeStrip(width: number) {
  strip.width = width;
  activeObservers.forEach((observer) => pendingObservers.add(observer));
  nextFrame();
}

function panel(ids: string[], selectedId: string, maxVisible?: number) {
  return (
    <MemoryRouter>
      <ContentPanel
        tabs={{
          items: ids.map((id) => ({ id, label: id })),
          selectedId,
          maxVisible,
          onSelect: vi.fn(),
        }}
      >
        <div />
      </ContentPanel>
    </MemoryRouter>
  );
}

function selectedTabBounds() {
  const { left, right } = screen
    .getByRole('tab', { selected: true })
    .getBoundingClientRect();
  return { left, right };
}

describe('ContentPanel selected tab', () => {
  beforeAll(() => {
    vi.useFakeTimers({
      toFake: ['requestAnimationFrame', 'cancelAnimationFrame'],
    });
    globalThis.ResizeObserver = ResizeObserverMock;
    Object.defineProperty(HTMLElement.prototype, 'scrollBy', {
      configurable: true,
      value: scrollBy,
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        return layoutRect(this);
      },
    );
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    strip.width = 300;
    strip.scrollLeft = 0;
    scrollBy.mockClear();
  });

  it('scrolls to the selected tab once it renders after the selection', () => {
    const { rerender } = render(panel(['all'], 'e'));
    nextFrame();
    expect(scrollBy).not.toHaveBeenCalled();

    rerender(panel(['all', 'b', 'c', 'd', 'e'], 'e'));
    nextFrame();

    expect(scrollBy).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'auto' }),
    );
    expect(selectedTabBounds()).toEqual({ left: 200, right: 300 });
  });

  it('keeps the selected tab in view when the tabs reorder or the strip narrows', () => {
    const { rerender } = render(panel(['all', 'c', 'b', 'd', 'e'], 'c'));
    nextFrame();
    expect(scrollBy).not.toHaveBeenCalled();

    rerender(panel(['all', 'b', 'd', 'e', 'c'], 'c'));
    nextFrame();
    expect(selectedTabBounds()).toEqual({ left: 200, right: 300 });

    resizeStrip(200);
    expect(selectedTabBounds()).toEqual({ left: 100, right: 200 });
    expect(scrollBy).not.toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'smooth' }),
    );
  });

  it('scrolls smoothly to a tab selected from outside the strip', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const { rerender } = render(panel(ids, 'e'));
    nextFrame();
    expect(scrollBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: 'auto' }),
    );

    rerender(panel(ids, 'b'));
    nextFrame();

    expect(scrollBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: 'smooth' }),
    );
    expect(selectedTabBounds()).toEqual({ left: 48, right: 148 });
  });

  it('scrolls to a tab selected from the More menu', () => {
    const ids = ['all', 'b', 'c', 'd', 'e', 'f'];
    const { rerender } = render(panel(ids, 'all', 3));
    nextFrame();

    rerender(panel(ids, 'f', 3));
    nextFrame();

    expect(scrollBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: 'smooth' }),
    );
    expect(selectedTabBounds()).toEqual({ left: 200, right: 300 });
  });

  it('centers a tab that is too wide for the chevron margins', () => {
    strip.width = 150;
    render(panel(['a', 'b', 'c', 'd', 'e'], 'c'));
    nextFrame();

    expect(selectedTabBounds()).toEqual({ left: 25, right: 125 });
  });
});
